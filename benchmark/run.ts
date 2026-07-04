// 3-phase benchmark: no-codegraph (baseline) vs codegraph vs hybrid Graph-RAG.
// Runs the same labeled queries through each phase over the SAME index and
// scores Recall@k / Recall@5 / Precision@k / MRR, plus context-size and
// files-touched (the report's token/tool-call story).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HybridGraphRag, RetrievalResult } from "../src/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.join(here, "sample-app");

interface GoldQuery {
  id: string;
  type: "name" | "intent" | "relational";
  query: string;
  relevant: string[];
  note?: string;
}
const gold = JSON.parse(fs.readFileSync(path.join(here, "queries.json"), "utf8")) as {
  k: number;
  queries: GoldQuery[];
};
const K = gold.k;

const norm = (s: string) => s.trim().toLowerCase();
function retrievedNames(r: RetrievalResult): string[] {
  return r.nodes.map((n) => norm(n.node.name));
}

interface QMetrics {
  recallK: number;
  recall5: number;
  precisionK: number;
  mrr: number;
  hits: number;
  tokens: number;
  files: number;
  candidates: number;
  found: string[];
  missed: string[];
}

function score(r: RetrievalResult, relevant: string[]): QMetrics {
  const rel = relevant.map(norm);
  const names = retrievedNames(r);
  const topK = names.slice(0, K);
  const top5 = names.slice(0, 5);
  const found = rel.filter((x) => topK.includes(x));
  const missed = rel.filter((x) => !topK.includes(x));
  let firstRank = 0;
  for (let i = 0; i < names.length; i++) {
    if (rel.includes(names[i])) {
      firstRank = i + 1;
      break;
    }
  }
  return {
    recallK: found.length / rel.length,
    recall5: rel.filter((x) => top5.includes(x)).length / rel.length,
    precisionK: found.length / Math.max(1, Math.min(K, topK.length)),
    mrr: firstRank ? 1 / firstRank : 0,
    hits: found.length,
    tokens: r.approxTokens,
    files: r.stats.filesTouched,
    candidates: r.stats.candidates,
    found: found,
    missed: missed,
  };
}

const PHASES = [
  { key: "baseline", label: "Phase 1 — no CodeGraph (grep)", run: (rag: HybridGraphRag, q: string) => rag.retrieveBaseline(q, { topK: K }) },
  { key: "codegraph", label: "Phase 2 — CodeGraph", run: (rag: HybridGraphRag, q: string) => rag.retrieveCodegraph(q, { topK: K }) },
  { key: "hybrid", label: "Phase 3 — Hybrid Graph-RAG", run: (rag: HybridGraphRag, q: string) => rag.retrieveHybrid(q, { topK: K }) },
] as const;

const rag = await HybridGraphRag.open(repo);

const perQuery: Record<string, Record<string, QMetrics>> = {};
for (const q of gold.queries) {
  perQuery[q.id] = {};
  for (const p of PHASES) perQuery[q.id][p.key] = score(p.run(rag, q.query), q.relevant);
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}
function agg(phaseKey: string, filter?: (q: GoldQuery) => boolean) {
  const qs = gold.queries.filter((q) => (filter ? filter(q) : true));
  const m = qs.map((q) => perQuery[q.id][phaseKey]);
  return {
    recallK: mean(m.map((x) => x.recallK)),
    recall5: mean(m.map((x) => x.recall5)),
    precisionK: mean(m.map((x) => x.precisionK)),
    mrr: mean(m.map((x) => x.mrr)),
    tokens: mean(m.map((x) => x.tokens)),
    files: mean(m.map((x) => x.files)),
    candidates: mean(m.map((x) => x.candidates)),
  };
}

const pct = (x: number) => (x * 100).toFixed(1) + "%";
const f2 = (x: number) => x.toFixed(2);
const f1 = (x: number) => x.toFixed(1);

// ---------- build report ----------
let md = `# Kết quả benchmark Hybrid Graph-RAG — so sánh 3 giai đoạn\n\n`;
md += `Index: \`benchmark/sample-app\` · ${gold.queries.length} truy vấn có nhãn · K = ${K}\n\n`;
md += `Cả 3 giai đoạn truy vấn trên **cùng một index CodeGraph**; khác biệt duy nhất là *phương pháp truy hồi*.\n\n`;

md += `## Tổng hợp (trung bình trên toàn bộ truy vấn)\n\n`;
md += `| Giai đoạn | Recall@${K} | Recall@5 | Precision@${K} | MRR | Context (tokens) | Files chạm tới |\n`;
md += `|---|---|---|---|---|---|---|\n`;
for (const p of PHASES) {
  const a = agg(p.key);
  md += `| ${p.label} | ${pct(a.recallK)} | ${pct(a.recall5)} | ${pct(a.precisionK)} | ${f2(a.mrr)} | ${f1(a.tokens)} | ${f1(a.files)} |\n`;
}

md += `\n## Recall@${K} theo loại truy vấn\n\n`;
md += `| Loại | P1 no-CG | P2 CodeGraph | P3 Hybrid |\n|---|---|---|---|\n`;
for (const t of ["name", "intent", "relational"] as const) {
  const row = PHASES.map((p) => pct(agg(p.key, (q) => q.type === t).recallK));
  md += `| ${t} | ${row[0]} | ${row[1]} | ${row[2]} |\n`;
}

md += `\n## Chi tiết từng truy vấn (Recall@${K})\n\n`;
md += `| ID | Loại | Truy vấn | P1 | P2 | P3 |\n|---|---|---|---|---|---|\n`;
for (const q of gold.queries) {
  const r = PHASES.map((p) => pct(perQuery[q.id][p.key].recallK));
  md += `| ${q.id} | ${q.type} | ${q.query.replace(/\|/g, "\\|")} | ${r[0]} | ${r[1]} | ${r[2]} |\n`;
}

md += `\n## Ghi chú nổi bật\n\n`;
for (const q of gold.queries) {
  const p2 = perQuery[q.id]["codegraph"];
  const p3 = perQuery[q.id]["hybrid"];
  if (p3.recallK - p2.recallK >= 0.34 || (q.id === "r2")) {
    md += `- **${q.id}** "${q.query}" — P2 missed \`${p2.missed.join(", ") || "—"}\`; P3 found \`${p3.found.join(", ") || "—"}\`. ${q.note ?? ""}\n`;
  }
}

// ---------- write outputs ----------
const outDir = path.join(here, "..", "results");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  path.join(outDir, "comparison.json"),
  JSON.stringify(
    {
      k: K,
      generatedAt: new Date().toISOString(),
      overall: Object.fromEntries(PHASES.map((p) => [p.key, agg(p.key)])),
      byType: Object.fromEntries(
        (["name", "intent", "relational"] as const).map((t) => [
          t,
          Object.fromEntries(PHASES.map((p) => [p.key, agg(p.key, (q) => q.type === t)])),
        ]),
      ),
      perQuery,
    },
    null,
    2,
  ),
);
fs.writeFileSync(path.join(outDir, "comparison.md"), md);

// ---------- console summary ----------
console.log(md);
console.log(`\nWrote results/comparison.md and results/comparison.json`);
