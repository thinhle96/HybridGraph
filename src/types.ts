// Shared types for the Hybrid Graph-RAG layer over CodeGraph.

export interface CgNode {
  id: string;
  kind: string;
  name: string;
  qualifiedName: string | null;
  filePath: string;
  language: string;
  startLine: number;
  endLine: number;
  docstring: string | null;
  signature: string | null;
  returnType: string | null;
  isExported: boolean;
}

export interface CgEdge {
  source: string;
  target: string;
  kind: string;
  provenance: string | null;
  line: number | null;
  col: number | null;
}

export interface ScoredNode {
  node: CgNode;
  score: number;
  /** Where the candidate came from / why it scored — for explainability. */
  reasons: string[];
}

export interface RetrievalStats {
  phase: string;
  lexicalSeeds: number;
  semanticSeeds: number;
  graphExpanded: number;
  candidates: number;
  filesTouched: number;
}

export interface RetrievalResult {
  query: string;
  nodes: ScoredNode[];
  contextMarkdown: string;
  approxTokens: number;
  stats: RetrievalStats;
}

/** Kinds that represent something a developer would want retrieved. */
export const RETRIEVABLE_KINDS = new Set([
  "class",
  "struct",
  "interface",
  "trait",
  "protocol",
  "function",
  "method",
  "property",
  "field",
  "variable",
  "constant",
  "enum",
  "enum_member",
  "type_alias",
  "route",
  "component",
]);
