// 3-phase benchmark on a REAL repo (default: hono), parametrized by REPO_DIR + queries file.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { HybridGraphRag, RetrievalResult } from "../src/index.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = process.env.REPO_DIR || "/tmp/hono";
const goldPath = process.env.QUERIES || path.join(here, "queries-hono.json");
const outBase = process.env.OUT_BASE || "comparison-hono";

interface GoldQuery { id: string; type: "name" | "intent" | "relational"; query: string; relevant: string[]; note?: string; }
const gold = JSON.parse(fs.readFileSync(goldPath, "utf8")) as { k: number; repo?: string; queries: GoldQuery[] };
const K = gold.k;

const norm = (s: string) => s.trim().toLowerCase();
const retrievedNames = (r: RetrievalResult) => r.nodes.map((n) => norm(n.node.name));

interface QMetrics { recallK: number; recall5: number; precisionK: number; mrr: number; hits: number; tokens: number; files: number; candidates: number; found: string[]; missed: string[]; }
function score(r: RetrievalResult, relevant: string[]): QMetrics {
  const rel = relevant.map(norm);
  const names = retrievedNames(r);
  const topK = names.slice(0, K), top5 = names.slice(0, 5);
  const found = rel.filter((x) => topK.includes(x));
  const missed = rel.filter((x) => !topK.includes(x));
  let firstRank = 0;
  for (let i = 0; i < names.length; i++) { if (rel.includes(names[i])) { firstRank = i + 1; break; } }
  return { recallK: found.length / rel.length, recall5: rel.filter((x) => top5.includes(x)).length / rel.length,
    precisionK: found.length / Math.max(1, Math.min(K, topK.length)), mrr: firstRank ? 1 / firstRank : 0,
    hits: found.length, tokens: r.approxTokens, files: r.stats.filesTouched, candidates: r.stats.candidates, found, missed };
}

const PHASES = [
  { key: "baseline", label: "Không CodeGraph (grep)", run: (rag: HybridGraphRag, q: string) => rag.retrieveBaseline(q, { topK: K }) },
  { key: "codegraph", label: "CodeGraph", run: (rag: HybridGraphRag, q: string) => rag.retrieveCodegraph(q, { topK: K }) },
  { key: "hybrid", label: "Hybrid Graph-RAG", run: (rag: HybridGraphRag, q: string) => rag.retrieveHybrid(q, { topK: K }) },
] as const;

const rag = await HybridGraphRag.open(repo);
const perQuery: Record<string, Record<string, QMetrics>> = {};
for (const q of gold.queries) { perQuery[q.id] = {}; for (const p of PHASES) perQuery[q.id][p.key] = score(p.run(rag, q.query), q.relevant); }

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
function agg(k: string, filter?: (q: GoldQuery) => boolean) {
  const m = gold.queries.filter((q) => (filter ? filter(q) : true)).map((q) => perQuery[q.id][k]);
  return { recallK: mean(m.map((x) => x.recallK)), recall5: mean(m.map((x) => x.recall5)), precisionK: mean(m.map((x) => x.precisionK)),
    mrr: mean(m.map((x) => x.mrr)), tokens: mean(m.map((x) => x.tokens)), files: mean(m.map((x) => x.files)) };
}
const pct = (x: number) => (x * 100).toFixed(1) + "%";
const f2 = (x: number) => x.toFixed(2), f1 = (x: number) => x.toFixed(1);

let md = `# Benchmark Hybrid Graph-RAG trên repo thật — ${gold.repo ?? repo}\n\n`;
md += `Repo: \`${gold.repo ?? repo}\` · ${gold.queries.length} truy vấn có nhãn · K = ${K}\n\n`;
md += `Cả 3 cấu hình truy vấn trên **cùng một index CodeGraph**; khác biệt duy nhất là *phương pháp truy hồi*.\n\n`;
md += `## Tổng hợp (trung bình toàn bộ truy vấn)\n\n`;
md += `| Cấu hình | Recall@${K} | Recall@5 | Precision@${K} | MRR | Context (tokens) | Files chạm |\n|---|---|---|---|---|---|---|\n`;
for (const p of PHASES) { const a = agg(p.key); md += `| ${p.label} | ${pct(a.recallK)} | ${pct(a.recall5)} | ${pct(a.precisionK)} | ${f2(a.mrr)} | ${f1(a.tokens)} | ${f1(a.files)} |\n`; }
md += `\n## Recall@${K} theo loại truy vấn\n\n| Loại | Không CG | CodeGraph | Hybrid |\n|---|---|---|---|\n`;
for (const t of ["name", "intent", "relational"] as const) { const row = PHASES.map((p) => pct(agg(p.key, (q) => q.type === t).recallK)); md += `| ${t} | ${row[0]} | ${row[1]} | ${row[2]} |\n`; }
md += `\n## Chi tiết từng truy vấn (Recall@${K})\n\n| ID | Loại | Truy vấn | P1 | P2 | P3 |\n|---|---|---|---|---|---|\n`;
for (const q of gold.queries) { const r = PHASES.map((p) => pct(perQuery[q.id][p.key].recallK)); md += `| ${q.id} | ${q.type} | ${q.query.replace(/\|/g, "\\|")} | ${r[0]} | ${r[1]} | ${r[2]} |\n`; }
md += `\n## Ghi chú nổi bật\n\n`;
for (const q of gold.queries) { const p2 = perQuery[q.id]["codegraph"], p3 = perQuery[q.id]["hybrid"]; if (p3.recallK - p2.recallK >= 0.34 || p3.recallK - perQuery[q.id]["baseline"].recallK >= 0.5) md += `- **${q.id}** "${q.query}" — P2 thiếu \`${p2.missed.join(", ") || "—"}\`; P3 thấy \`${p3.found.join(", ") || "—"}\`. ${q.note ?? ""}\n`; }

const outDir = path.join(here, "..", "results");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `${outBase}.json`), JSON.stringify({ k: K, repo: gold.repo ?? repo, generatedAt: new Date().toISOString(),
  overall: Object.fromEntries(PHASES.map((p) => [p.key, agg(p.key)])),
  byType: Object.fromEntries((["name","intent","relational"] as const).map((t) => [t, Object.fromEntries(PHASES.map((p) => [p.key, agg(p.key, (q) => q.type === t)]))])),
  perQuery }, null, 2));
fs.writeFileSync(path.join(outDir, `${outBase}.md`), md);
console.log(md);
console.log(`\nWrote results/${outBase}.md and results/${outBase}.json`);
