// Embedder — the pluggable "semantic" slot of the Hybrid Graph-RAG pipeline.
//
// The default implementation (LexicalSemanticEmbedder) is a fully offline,
// dependency-free vector-space retriever: TF-IDF over identifier-split tokens
// with domain synonym expansion at query time. It captures the essential
// property the report asks for in Mục 5.3/5.4 — matching natural-language
// *intent* onto code symbols even when surface tokens don't overlap — while
// running with no API key and no model download (honouring "100% local").
//
// A production system swaps this for a real code-embedding model behind the
// same `Embedder` interface: `fit()` batch-embeds the corpus, `search()`
// embeds the query and does cosine over cached vectors. Nothing else changes.

import { tokenize } from "../text/tokenize.js";
import { expand } from "../text/synonyms.js";

export interface EmbDoc {
  id: string;
  text: string;
}

export interface Embedder {
  readonly name: string;
  fit(docs: EmbDoc[]): Promise<void>;
  /** Cosine similarity of `text` vs every fitted doc, highest first. */
  search(text: string, topK: number): { id: string; score: number }[];
}

type SparseVec = Map<string, number>;

function l2normalize(v: SparseVec): void {
  let n = 0;
  for (const x of v.values()) n += x * x;
  n = Math.sqrt(n) || 1;
  for (const [k, x] of v) v.set(k, x / n);
}
function cosine(a: SparseVec, b: SparseVec): number {
  // both are L2-normalised, so cosine == dot product over shared keys
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let s = 0;
  for (const [k, x] of small) {
    const y = big.get(k);
    if (y) s += x * y;
  }
  return s;
}

const SYNONYM_WEIGHT = 0.6;

export class LexicalSemanticEmbedder implements Embedder {
  readonly name = "lexical-semantic-tfidf";
  private idf = new Map<string, number>();
  private docVecs = new Map<string, SparseVec>();

  async fit(docs: EmbDoc[]): Promise<void> {
    const N = docs.length;
    const df = new Map<string, number>();
    const docTokens = new Map<string, string[]>();
    for (const d of docs) {
      const toks = tokenize(d.text);
      docTokens.set(d.id, toks);
      for (const t of new Set(toks)) df.set(t, (df.get(t) ?? 0) + 1);
    }
    for (const [t, n] of df) this.idf.set(t, Math.log(1 + N / n));
    for (const d of docs) {
      const tf = new Map<string, number>();
      for (const t of docTokens.get(d.id)!) tf.set(t, (tf.get(t) ?? 0) + 1);
      const vec: SparseVec = new Map();
      for (const [t, c] of tf) {
        vec.set(t, (1 + Math.log(c)) * (this.idf.get(t) ?? 0));
      }
      l2normalize(vec);
      this.docVecs.set(d.id, vec);
    }
  }

  private queryVec(text: string): SparseVec {
    const weights = new Map<string, number>();
    for (const t of tokenize(text)) {
      weights.set(t, Math.max(weights.get(t) ?? 0, 1));
      for (const syn of expand(t)) {
        if (syn === t) continue;
        weights.set(syn, Math.max(weights.get(syn) ?? 0, SYNONYM_WEIGHT));
      }
    }
    const vec: SparseVec = new Map();
    for (const [t, w] of weights) {
      const idf = this.idf.get(t);
      if (idf) vec.set(t, w * idf); // unseen terms can't match any doc — drop
    }
    l2normalize(vec);
    return vec;
  }

  search(text: string, topK: number): { id: string; score: number }[] {
    const q = this.queryVec(text);
    const out: { id: string; score: number }[] = [];
    for (const [id, dv] of this.docVecs) {
      const s = cosine(q, dv);
      if (s > 0) out.push({ id, score: s });
    }
    out.sort((a, b) => b.score - a.score);
    return out.slice(0, topK);
  }
}
