// HybridGraphRag — the wrapped, reusable public API.
//
// One object exposes all three retrieval strategies the report compares, over
// the SAME CodeGraph index, so the difference is purely the retrieval method:
//
//   retrieveBaseline()  — Phase 1: no CodeGraph (grep + read)
//   retrieveCodegraph() — Phase 2: CodeGraph lexical search + call-graph
//   retrieveHybrid()    — Phase 3: semantic seeds + lexical seeds
//                                  + bridged relevance diffusion + hybrid rank
//
// answer() runs the hybrid retrieval and, if ANTHROPIC_API_KEY is set, asks
// Claude to write a grounded answer from the retrieved context.

import type { CgNode, RetrievalResult, ScoredNode } from "./types.js";
import { CodeGraphStore } from "./store/CodeGraphStore.js";
import { Embedder, LexicalSemanticEmbedder } from "./embed/Embedder.js";
import { diffuse, Diffused } from "./retrieval/diffuse.js";
import {
  classifyQuery,
  DESCRIPTIVE_WEIGHTS,
  RELATIONAL_WEIGHTS,
  CODEGRAPH_WEIGHTS,
} from "./retrieval/queryRouter.js";
import { Candidate, rankCandidates, DEFAULT_WEIGHTS, Weights } from "./rank/ranker.js";
import { assembleContext } from "./context/assemble.js";
import { grepRetrieve } from "./baselines/grepBaseline.js";

export interface RetrieveOptions {
  seedK?: number; // seeds per channel
  topK?: number; // final results
  depth?: number; // diffusion hops
  decay?: number; // per-hop diffusion decay
  includeSource?: boolean; // embed verbatim source in the context
  budgetTokens?: number; // context token budget
  weights?: Weights;
}

const DEFAULTS = {
  seedK: 8,
  topK: 12,
  depth: 2,
  decay: 0.55,
  includeSource: true,
  budgetTokens: 4000,
  weights: DEFAULT_WEIGHTS,
};

function corpusText(n: CgNode): string {
  return [n.name, n.qualifiedName ?? "", n.signature ?? "", n.returnType ?? "", n.docstring ?? ""]
    .filter(Boolean)
    .join(" ");
}

export class HybridGraphRag {
  private constructor(
    public readonly repoPath: string,
    private readonly store: CodeGraphStore,
    private readonly embedder: Embedder,
  ) {}

  /** Open a repo that already has a CodeGraph index (`codegraph init <repo>`). */
  static async open(
    repoPath: string,
    opts: { embedder?: Embedder } = {},
  ): Promise<HybridGraphRag> {
    const store = await CodeGraphStore.open(repoPath);
    const embedder = opts.embedder ?? new LexicalSemanticEmbedder();
    await embedder.fit(store.symbols().map((n) => ({ id: n.id, text: corpusText(n) })));
    return new HybridGraphRag(repoPath, store, embedder);
  }

  // -------------------- Phase 1: no CodeGraph --------------------
  retrieveBaseline(query: string, opts: RetrieveOptions = {}): RetrievalResult {
    const o = { ...DEFAULTS, ...opts };
    const { ranked, filesScanned } = grepRetrieve(this.repoPath, query, o.topK);
    const nodes: ScoredNode[] = ranked.map((h) => ({
      node: {
        id: `${h.filePath}:${h.startLine}`,
        kind: "symbol",
        name: h.name,
        qualifiedName: null,
        filePath: h.filePath,
        language: "typescript",
        startLine: h.startLine,
        endLine: h.startLine,
        docstring: null,
        signature: null,
        returnType: null,
        isExported: false,
      },
      score: h.score,
      reasons: ["grep match"],
    }));
    const ctx = assembleContext(this.repoPath, nodes, {
      includeSource: false,
      budgetTokens: o.budgetTokens,
    });
    return {
      query,
      nodes,
      contextMarkdown: ctx.markdown,
      approxTokens: ctx.tokens,
      stats: {
        phase: "baseline",
        lexicalSeeds: nodes.length,
        semanticSeeds: 0,
        graphExpanded: 0,
        candidates: nodes.length,
        filesTouched: filesScanned, // had to scan every file
      },
    };
  }

  // -------------------- Phase 2: CodeGraph --------------------
  retrieveCodegraph(query: string, opts: RetrieveOptions = {}): RetrievalResult {
    const plan = classifyQuery(query);
    const o = { ...DEFAULTS, weights: opts.weights ?? CODEGRAPH_WEIGHTS, ...opts };
    const lex = this.store.searchNodes(query, o.seedK);
    const maxLex = Math.max(1e-9, ...lex.map((l) => l.score));
    const lexById = new Map(lex.map((l) => [l.node.id, l.score]));
    const seedMass = new Map(lex.map((l) => [l.node.id, l.score / maxLex]));

    const diff = diffuse(this.store, seedMass, {
      depth: o.depth,
      decay: o.decay,
      bridged: false, // plain CodeGraph call edges (no instance-method bridge)
      direction: plan.direction,
    });
    const cands = this.buildCandidates({ lexById, semById: new Map(), diff });
    return this.finish(query, cands, o, {
      phase: `codegraph:${plan.direction}`,
      lexicalSeeds: lex.length,
      semanticSeeds: 0,
      graphExpanded: diff.size,
    });
  }

  // -------------------- Phase 3: Hybrid Graph-RAG --------------------
  retrieveHybrid(query: string, opts: RetrieveOptions = {}): RetrievalResult {
    const plan = classifyQuery(query);
    const mode = plan.mode;
    const o = {
      ...DEFAULTS,
      // route channel weights by query intent (override-able)
      weights: opts.weights ?? (mode === "relational" ? RELATIONAL_WEIGHTS : DESCRIPTIVE_WEIGHTS),
      ...opts,
    };

    // (A) semantic seeds
    const sem = this.embedder.search(query, o.seedK);
    const maxSem = Math.max(1e-9, ...sem.map((s) => s.score));
    const semById = new Map(sem.map((s) => [s.id, s.score / maxSem]));

    // (B) lexical seeds
    const lex = this.store.searchNodes(query, o.seedK);
    const maxLex = Math.max(1e-9, ...lex.map((l) => l.score));
    const lexById = new Map(lex.map((l) => [l.node.id, l.score]));

    // Seed mass to diffuse from. For relational queries the diffusion must flow
    // from the *named anchor* (the lexical hit), not from a cloud of topically
    // similar symbols, so we exclude the semantic channel from the seed mass.
    const seedMass = new Map<string, number>();
    for (const [id, sc] of lexById)
      seedMass.set(id, Math.max(seedMass.get(id) ?? 0, sc / maxLex));
    if (mode === "descriptive") {
      for (const [id, s] of semById) seedMass.set(id, Math.max(seedMass.get(id) ?? 0, s));
    }

    // (C) bridged relevance diffusion (recovers instance-method edges)
    const diff = diffuse(this.store, seedMass, {
      depth: o.depth,
      decay: o.decay,
      bridged: true,
      direction: plan.direction,
    });

    // (D) rank + assemble
    const cands = this.buildCandidates({ lexById, semById, diff });
    return this.finish(query, cands, o, {
      phase: `hybrid:${mode}:${plan.direction}`,
      lexicalSeeds: lex.length,
      semanticSeeds: sem.length,
      graphExpanded: diff.size,
    });
  }

  /** Hybrid retrieval + (optional) grounded Claude answer. */
  async answer(
    query: string,
    opts: RetrieveOptions = {},
  ): Promise<{ answer: string | null; retrieval: RetrievalResult }> {
    const retrieval = this.retrieveHybrid(query, opts);
    let answer: string | null = null;
    if (process.env.ANTHROPIC_API_KEY) {
      const { generateAnswer } = await import("./generate/claude.js");
      answer = await generateAnswer(query, retrieval.contextMarkdown);
    }
    return { answer, retrieval };
  }

  // -------------------- shared helpers --------------------
  private buildCandidates(args: {
    lexById: Map<string, number>;
    semById: Map<string, number>;
    diff: Map<string, Diffused>;
  }): Candidate[] {
    const ids = new Set<string>([
      ...args.lexById.keys(),
      ...args.semById.keys(),
      ...args.diff.keys(),
    ]);
    const cands: Candidate[] = [];
    for (const id of ids) {
      const node = this.store.getNode(id);
      if (!node) continue;
      const d = args.diff.get(id);
      const reasons: string[] = [];
      if (args.semById.has(id)) reasons.push("semantic");
      if (args.lexById.has(id)) reasons.push("lexical");
      if (d) reasons.push(...d.reasons);
      cands.push({
        node,
        semSim: args.semById.get(id) ?? 0,
        lex: args.lexById.get(id) ?? 0,
        diffuse: d?.mass ?? 0,
        degree: this.store.degree(id),
        reasons,
      });
    }
    return cands;
  }

  private finish(
    query: string,
    cands: Candidate[],
    o: typeof DEFAULTS,
    stats: { phase: string; lexicalSeeds: number; semanticSeeds: number; graphExpanded: number },
  ): RetrievalResult {
    const ranked = rankCandidates(cands, o.weights)
      .slice(0, o.topK)
      .map((r): ScoredNode => ({ node: r.node, score: r.score, reasons: r.reasons }));
    const ctx = assembleContext(this.repoPath, ranked, {
      includeSource: o.includeSource,
      budgetTokens: o.budgetTokens,
    });
    return {
      query,
      nodes: ranked,
      contextMarkdown: ctx.markdown,
      approxTokens: ctx.tokens,
      stats: { ...stats, candidates: cands.length, filesTouched: ctx.filesTouched },
    };
  }
}
