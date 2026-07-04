// End-to-end demo of the wrapped API: hybrid retrieval + (optional) grounded
// Claude answer. Runs fully offline; if ANTHROPIC_API_KEY is set it also calls
// claude-opus-4-8 to write the answer from the retrieved context.
//
// Usage:  npm run demo:answer            (offline — prints retrieved context)
//         ANTHROPIC_API_KEY=... npm run demo:answer
import { HybridGraphRag } from "../src/index.js";

const question = process.argv.slice(2).join(" ") ||
  "where do we charge a customer's credit card?";

const rag = await HybridGraphRag.open("benchmark/sample-app");
const { answer, retrieval } = await rag.answer(question, { topK: 8 });

console.log(`Q: ${question}`);
console.log(`\nRetrieved (${retrieval.stats.phase}, ~${retrieval.approxTokens} tokens, ${retrieval.stats.filesTouched} files):`);
for (const n of retrieval.nodes) {
  console.log(`  - ${n.node.name}  (${n.node.filePath}:${n.node.startLine})  [${n.reasons.join(", ")}]`);
}

console.log("\n--- grounded context handed to the LLM ---");
console.log(retrieval.contextMarkdown);

console.log("\n--- answer ---");
if (answer) console.log(answer);
else console.log("(set ANTHROPIC_API_KEY to have claude-opus-4-8 answer from the context above)");
