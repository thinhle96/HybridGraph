// CodeGraphStore — the wrapped access layer over a CodeGraph index.
//
// It opens `.codegraph/codegraph.db` directly (via sql.js, so it works on any
// Node version without a native build) and exposes the same shape of queries
// the CodeGraph library/CLI offers: searchNodes, getCallers, getCallees,
// getImpactRadius — plus the instance-method bridge the Hybrid layer needs.
//
// Reading the index directly is exactly what the report's reproduction did
// (Mục 3.15) and is how the library consumes its own SQLite store.

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import type { CgNode, CgEdge } from "../types.js";
import { RETRIEVABLE_KINDS } from "../types.js";

const require = createRequire(import.meta.url);

// Natural-language filler words so a full question doesn't pollute lexical hits.
const QUERY_STOPWORDS = new Set([
  "the", "and", "for", "are", "was", "were", "how", "what", "where", "which",
  "when", "who", "does", "did", "this", "that", "with", "from", "our", "your",
  "their", "them", "you", "function", "method", "class", "code", "call",
  "called", "calls", "happens", "all", "any", "into", "via", "would",
]);

interface SqlJsStatic {
  Database: new (data: Uint8Array) => SqlJsDatabase;
}
interface SqlJsDatabase {
  exec(sql: string): Array<{ columns: string[]; values: unknown[][] }>;
  close(): void;
}

function rowsToObjects(
  res: Array<{ columns: string[]; values: unknown[][] }>,
): Record<string, unknown>[] {
  if (res.length === 0) return [];
  const { columns, values } = res[0];
  return values.map((row) => {
    const obj: Record<string, unknown> = {};
    columns.forEach((c, i) => (obj[c] = row[i]));
    return obj;
  });
}

export class CodeGraphStore {
  private nodesById = new Map<string, CgNode>();
  private out = new Map<string, CgEdge[]>(); // by source
  private inc = new Map<string, CgEdge[]>(); // by target

  // Precise instance-method resolution (the Hybrid bridge):
  // methodCallers[methodId]  = sources that call that exact method
  // sourceCallees[sourceId]  = exact methods invoked through singleton consts
  private methodCallers = new Map<string, Set<string>>();
  private sourceCallees = new Map<string, Set<string>>();
  private lineCache = new Map<string, string[]>();

  private constructor(
    public readonly repoPath: string,
    nodes: CgNode[],
    private readonly edges: CgEdge[],
  ) {
    for (const n of nodes) this.nodesById.set(n.id, n);
    for (const e of edges) {
      (this.out.get(e.source) ?? this.out.set(e.source, []).get(e.source)!).push(e);
      (this.inc.get(e.target) ?? this.inc.set(e.target, []).get(e.target)!).push(e);
    }
  }

  static async open(repoPath: string): Promise<CodeGraphStore> {
    const dbPath = path.join(repoPath, ".codegraph", "codegraph.db");
    if (!fs.existsSync(dbPath)) {
      throw new Error(`No CodeGraph index at ${dbPath}. Run: codegraph init ${repoPath}`);
    }
    const initSqlJs = (await import("sql.js")).default as unknown as (
      cfg?: { locateFile?: (f: string) => string },
    ) => Promise<SqlJsStatic>;
    const wasmPath = require.resolve("sql.js/dist/sql-wasm.wasm");
    const SQL = await initSqlJs({ locateFile: () => wasmPath });
    const db = new SQL.Database(fs.readFileSync(dbPath));

    const nodes = rowsToObjects(
      db.exec(
        `SELECT id, kind, name, qualified_name, file_path, language,
                start_line, end_line, docstring, signature, return_type, is_exported
         FROM nodes`,
      ),
    ).map(
      (r): CgNode => ({
        id: String(r.id),
        kind: String(r.kind),
        name: String(r.name ?? ""),
        qualifiedName: r.qualified_name == null ? null : String(r.qualified_name),
        filePath: String(r.file_path ?? ""),
        language: String(r.language ?? ""),
        startLine: Number(r.start_line ?? 0),
        endLine: Number(r.end_line ?? 0),
        docstring: r.docstring == null ? null : String(r.docstring),
        signature: r.signature == null ? null : String(r.signature),
        returnType: r.return_type == null ? null : String(r.return_type),
        isExported: !!Number(r.is_exported ?? 0),
      }),
    );
    const edges = rowsToObjects(
      db.exec(`SELECT source, target, kind, provenance, line, col FROM edges`),
    ).map(
      (r): CgEdge => ({
        source: String(r.source),
        target: String(r.target),
        kind: String(r.kind),
        provenance: r.provenance == null ? null : String(r.provenance),
        line: r.line == null ? null : Number(r.line),
        col: r.col == null ? null : Number(r.col),
      }),
    );
    db.close();
    const store = new CodeGraphStore(repoPath, nodes, edges);
    store.indexInstanceCalls();
    return store;
  }

  // ---- Precise instance-method resolution ----
  //
  // CodeGraph resolves `obj.method(...)` onto the singleton *constant*
  // (e.g. placeOrder -> paymentService) and loses which member was called.
  // But each call edge keeps line/col, so we read the call site, recover the
  // `.member`, and resolve it to the actual method. This recovers the missing
  // method-level edge WITHOUT the over-expansion of "add every class method".
  private indexInstanceCalls(): void {
    for (const e of this.edges) {
      if (e.kind !== "calls") continue;
      const target = this.nodesById.get(e.target);
      if (!target || target.kind !== "constant") continue;
      const member = this.memberAtCallSite(e, target.name);
      if (!member) continue;
      const methodId = this.resolveMethod(target.id, member);
      if (!methodId) continue;
      (this.methodCallers.get(methodId) ?? this.methodCallers.set(methodId, new Set()).get(methodId)!).add(e.source);
      (this.sourceCallees.get(e.source) ?? this.sourceCallees.set(e.source, new Set()).get(e.source)!).add(methodId);
    }
  }

  private sourceLines(filePath: string): string[] {
    let lines = this.lineCache.get(filePath);
    if (!lines) {
      try {
        lines = fs.readFileSync(path.join(this.repoPath, filePath), "utf8").split(/\r?\n/);
      } catch {
        lines = [];
      }
      this.lineCache.set(filePath, lines);
    }
    return lines;
  }

  /** Member name in `<constName>.<member>` at the call site of edge `e`. */
  private memberAtCallSite(e: CgEdge, constName: string): string | null {
    const src = this.nodesById.get(e.source);
    if (!src || e.line == null) return null;
    const line = this.sourceLines(src.filePath)[e.line - 1];
    if (!line) return null;
    const re = new RegExp(`\\b${constName}\\s*\\.\\s*([A-Za-z_$][\\w$]*)`, "g");
    let best: string | null = null;
    let bestDist = Infinity;
    for (let m = re.exec(line); m; m = re.exec(line)) {
      const dist = e.col == null ? 0 : Math.abs(m.index - e.col);
      if (dist < bestDist) {
        bestDist = dist;
        best = m[1];
      }
    }
    return best;
  }

  /** Method named `member` on the class the constant `constId` instantiates. */
  private resolveMethod(constId: string, member: string): string | null {
    const file = (this.inc.get(constId) ?? [])
      .filter((e) => e.kind === "contains")
      .map((e) => this.nodesById.get(e.source))
      .find((n) => n && n.kind === "file");
    if (!file) return null;
    for (const ie of this.out.get(file.id) ?? []) {
      if (ie.kind !== "instantiates") continue;
      const cls = this.nodesById.get(ie.target);
      if (!cls) continue;
      for (const ce of this.out.get(cls.id) ?? []) {
        if (ce.kind !== "contains") continue;
        const m = this.nodesById.get(ce.target);
        if (m && m.kind === "method" && m.name === member) return m.id;
      }
    }
    return null;
  }

  // ---- accessors ----
  getNode(id: string): CgNode | undefined {
    return this.nodesById.get(id);
  }

  degree(id: string): number {
    return (this.out.get(id)?.length ?? 0) + (this.inc.get(id)?.length ?? 0);
  }

  symbols(): CgNode[] {
    return [...this.nodesById.values()].filter((n) => RETRIEVABLE_KINDS.has(n.kind));
  }

  allNodes(): CgNode[] {
    return [...this.nodesById.values()];
  }

  private outOf(id: string, kind?: string): CgEdge[] {
    const es = this.out.get(id) ?? [];
    return kind ? es.filter((e) => e.kind === kind) : es;
  }
  private incTo(id: string, kind?: string): CgEdge[] {
    const es = this.inc.get(id) ?? [];
    return kind ? es.filter((e) => e.kind === kind) : es;
  }

  // ---- Library-equivalent queries (mirror CodeGraph's CLI/lib surface) ----
  searchNodes(query: string, limit = 10): { node: CgNode; score: number }[] {
    const terms = query
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 3 && !QUERY_STOPWORDS.has(t));
    if (terms.length === 0) return [];
    const scored: { node: CgNode; score: number }[] = [];
    for (const n of this.symbols()) {
      const name = n.name.toLowerCase();
      const qn = (n.qualifiedName ?? "").toLowerCase();
      const sig = (n.signature ?? "").toLowerCase();
      const doc = (n.docstring ?? "").toLowerCase();
      let s = 0;
      for (const t of terms) {
        if (name === t) s += 100;
        else if (name.includes(t)) s += 40;
        if (qn.includes(t)) s += 10;
        if (sig.includes(t)) s += 6;
        if (doc.includes(t)) s += 4;
      }
      if (s > 0) scored.push({ node: n, score: s });
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit);
  }

  private byIds(ids: Iterable<string>): CgNode[] {
    const out: CgNode[] = [];
    for (const id of ids) {
      const n = this.nodesById.get(id);
      if (n) out.push(n);
    }
    return out;
  }

  /** Direct callers (incoming `calls`/`references`) — plain CodeGraph. */
  getCallers(id: string): CgNode[] {
    const ids = new Set<string>();
    for (const e of [...this.incTo(id, "calls"), ...this.incTo(id, "references")]) ids.add(e.source);
    return this.byIds(ids);
  }

  /** Direct callees (outgoing `calls`/`references`) — plain CodeGraph. */
  getCallees(id: string): CgNode[] {
    const ids = new Set<string>();
    for (const e of [...this.outOf(id, "calls"), ...this.outOf(id, "references")]) ids.add(e.target);
    return this.byIds(ids);
  }

  /** Blast radius: symbols affected by changing `id` (reverse traversal). */
  getImpactRadius(id: string, depth = 2): CgNode[] {
    const seen = new Set<string>([id]);
    let frontier = [id];
    const out: string[] = [];
    for (let d = 0; d < depth; d++) {
      const next: string[] = [];
      for (const cur of frontier) {
        for (const c of this.getBridgedCallers(cur)) {
          if (!seen.has(c.id)) {
            seen.add(c.id);
            next.push(c.id);
            out.push(c.id);
          }
        }
      }
      frontier = next;
    }
    return this.byIds(out);
  }

  /** Callers, with instance-method call sites recovered precisely. */
  getBridgedCallers(id: string): CgNode[] {
    const ids = new Set<string>();
    for (const c of this.getCallers(id)) ids.add(c.id);
    for (const s of this.methodCallers.get(id) ?? []) ids.add(s);
    return this.byIds(ids);
  }

  /** Callees, with singleton calls resolved to the exact method invoked. */
  getBridgedCallees(id: string): CgNode[] {
    const ids = new Set<string>();
    for (const c of this.getCallees(id)) {
      if (c.kind === "constant") continue; // replace the singleton with its method
      ids.add(c.id);
    }
    for (const m of this.sourceCallees.get(id) ?? []) ids.add(m);
    return this.byIds(ids);
  }
}
