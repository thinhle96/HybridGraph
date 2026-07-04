// Stage (D): RANK. Fuse the pipeline's signals into one score:
//   semantic similarity + lexical match + diffused graph relevance + centrality.
// Diffused mass (from src/retrieval/diffuse.ts) already encodes graph distance
// AND the confidence of the seed it flowed from, so a callee of a strong seed
// can outrank a merely topic-similar symbol.

import type { CgNode } from "../types.js";

export interface Candidate {
  node: CgNode;
  semSim: number; // [0,1] normalised
  lex: number; // raw lexical score (>=0)
  diffuse: number; // raw diffused graph mass (>=0)
  degree: number; // edge count, centrality proxy
  reasons: string[];
}

export interface Weights {
  semantic: number;
  lexical: number;
  graph: number;
  centrality: number;
}

export const DEFAULT_WEIGHTS: Weights = {
  semantic: 0.45,
  lexical: 0.4,
  graph: 0.6,
  centrality: 0.05,
};

export function rankCandidates(
  cands: Candidate[],
  weights: Weights = DEFAULT_WEIGHTS,
): { node: CgNode; score: number; reasons: string[] }[] {
  const maxLex = Math.max(1e-9, ...cands.map((c) => c.lex));
  const maxDiff = Math.max(1e-9, ...cands.map((c) => c.diffuse));
  const maxDeg = Math.max(1, ...cands.map((c) => c.degree));
  const scored = cands.map((c) => {
    const score =
      weights.semantic * c.semSim +
      weights.lexical * (c.lex / maxLex) +
      weights.graph * (c.diffuse / maxDiff) +
      weights.centrality * (c.degree / maxDeg);
    return { node: c.node, score, reasons: c.reasons };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored;
}
