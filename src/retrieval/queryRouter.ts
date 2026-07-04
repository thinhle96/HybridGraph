// Query-intent routing. The report's §5.3 architecture draws the semantic,
// lexical and graph channels in parallel; their right *mix* — and the call-graph
// *direction* to traverse — depends on what the question asks:
//
//   "where/how is X done?"          -> descriptive, both directions, semantic-led
//   "what does X call / use?"       -> relational, DOWNstream (callees)
//   "who calls X / affected by X?"  -> relational, UPstream (callers / dependents)
//
// The patterns are generic English question forms (not tied to any codebase).
// Choosing callees-vs-callers is exactly what a developer does picking
// `codegraph callees` vs `codegraph callers`, so both Phase 2 and Phase 3 use
// it; Phase 3 layers semantic seeding + the instance-method bridge on top.

import type { Weights } from "../rank/ranker.js";

export type QueryMode = "relational" | "descriptive";
export type Direction = "up" | "down" | "both";

export interface QueryPlan {
  mode: QueryMode;
  direction: Direction;
}

const DOWN_PATTERNS: RegExp[] = [
  /\bwhat\b[^?]*\bdoes\b[^?]*\b(call|use|invoke|depend|do|need)/i,
  /\bcallees?\b/i,
  /\bcalls?\s+what\b/i,
  /\bwhat\b[^?]*\bis\s+called\s+by\b/i,
];

const UP_PATTERNS: RegExp[] = [
  /\b(who|what|which)\b[^?]*\bcalls?\b/i,
  /\bcallers?\b/i,
  /\baffect(?:s|ed|ing)?\b/i,
  /\bimpact(?:s|ed)?\b/i,
  /\bblast\s+radius\b/i,
  /\bdepend(?:s|ent|encies|ency)?\s+on\b/i,
  /\bbreaks?\b[^?]*\bif\b/i,
  /\breferenc(?:e|es|ed|ing)\b/i,
  /\buse[sd]?\b[^?]*\bthis\b/i,
];

export function classifyQuery(query: string): QueryPlan {
  // DOWN first: "what does X call" matches both families; it is downstream.
  if (DOWN_PATTERNS.some((re) => re.test(query))) return { mode: "relational", direction: "down" };
  if (UP_PATTERNS.some((re) => re.test(query))) return { mode: "relational", direction: "up" };
  // "where/how is X done?" — the implementation is X plus what X calls, so a
  // descriptive query flows downstream. The upstream "who uses X / affected by
  // X" cases are caught by UP_PATTERNS above and routed to relational-up.
  return { mode: "descriptive", direction: "down" };
}

export const DESCRIPTIVE_WEIGHTS: Weights = {
  semantic: 0.45,
  lexical: 0.4,
  graph: 0.6,
  centrality: 0.05,
};

export const RELATIONAL_WEIGHTS: Weights = {
  semantic: 0.1,
  lexical: 0.35,
  graph: 0.7,
  centrality: 0.05,
};

// Phase 2 (raw CodeGraph) has no semantic channel.
export const CODEGRAPH_WEIGHTS: Weights = {
  semantic: 0,
  lexical: 0.4,
  graph: 0.6,
  centrality: 0.05,
};
