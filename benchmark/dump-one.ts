import { HybridGraphRag } from "../src/index.js";
const repo = process.env.REPO_DIR || "/tmp/hono";
const rag = await HybridGraphRag.open(repo);
const cases = [
  { id: "i3", q: "handle a thrown error and return a customized response", rel: ["onError","errorHandler"] },
  { id: "r2", q: "who calls compose?", rel: ["#dispatch","route","every"] },
];
const norm = (s:string)=>s.trim().toLowerCase();
for (const c of cases) {
  console.log(`\n================ ${c.id}: "${c.q}"`);
  console.log(`Đáp án đúng: [${c.rel.join(", ")}]`);
  const phases: [string, any][] = [
    ["P1 Không CodeGraph", rag.retrieveBaseline(c.q,{topK:10})],
    ["P2 CodeGraph",       rag.retrieveCodegraph(c.q,{topK:10})],
    ["P3 Hybrid",          rag.retrieveHybrid(c.q,{topK:10})],
  ];
  const rel = c.rel.map(norm);
  for (const [label, r] of phases) {
    const names = r.nodes.map((n:any)=>n.node.name);
    const marked = names.map((n:string,i:number)=> (rel.includes(norm(n))? `[${i+1}]✓${n}` : `${i+1}.${n}`));
    let firstRank=0; for(let i=0;i<names.length;i++){ if(rel.includes(norm(names[i]))){firstRank=i+1;break;} }
    const top10=names.slice(0,10).map(norm), top5=names.slice(0,5).map(norm);
    const foundK=rel.filter(x=>top10.includes(x)).length, found5=rel.filter(x=>top5.includes(x)).length;
    console.log(`\n  ${label}  (files chạm=${r.stats.filesTouched})`);
    console.log(`   top10: ${marked.slice(0,10).join("  ")}`);
    console.log(`   Recall@10=${foundK}/${rel.length}=${(100*foundK/rel.length).toFixed(0)}%  Recall@5=${found5}/${rel.length}=${(100*found5/rel.length).toFixed(0)}%  MRR=${firstRank?`1/${firstRank}=${(1/firstRank).toFixed(2)}`:"0"}`);
  }
}
