// Cross-checks the sql.js-backed CodeGraphStore against the real `codegraph`
// CLI, and demonstrates the instance-method bridge recovering an edge the CLI
// itself misses. Run: npm run validate:store
import { execFileSync } from "node:child_process";
import { CodeGraphStore } from "../src/store/CodeGraphStore.js";

const repo = "benchmark/sample-app";

function cli(args: string[]): unknown {
  // `codegraph` is a .cmd shim on Windows; shell:true lets the OS resolve it.
  const out = execFileSync("codegraph", [...args, "-p", repo, "--json"], {
    encoding: "utf8",
    shell: true,
  });
  return JSON.parse(out);
}

const store = await CodeGraphStore.open(repo);
let ok = true;
const eq = (label: string, a: unknown, b: unknown) => {
  const pass = JSON.stringify(a) === JSON.stringify(b);
  ok &&= pass;
  console.log(`  ${pass ? "OK " : "XX "} ${label}`);
  if (!pass) console.log(`       store=${JSON.stringify(a)}\n       cli  =${JSON.stringify(b)}`);
};

console.log("1) store.searchNodes mirrors `codegraph query`");
for (const term of ["chargeCard", "reserveStock", "validateOrder"]) {
  const storeTop = store.searchNodes(term, 1)[0]?.node.name;
  const cliTop = (cli(["query", term]) as { node: { name: string } }[])[0]?.node.name;
  eq(`query "${term}" top = ${storeTop}`, storeTop, cliTop);
}

console.log("\n2) The instance-method bridge recovers what `codegraph callers` misses");
const charge = store.symbols().find((n) => n.name === "chargeCard")!;
const cliCallers = (cli(["callers", "chargeCard"]) as { callers: unknown[] }).callers;
const bridged = store.getBridgedCallers(charge.id).map((n) => n.name);
console.log(`  codegraph callers chargeCard : ${JSON.stringify(cliCallers)}  (empty — resolves onto the singleton)`);
console.log(`  store.getBridgedCallers       : ${JSON.stringify(bridged)}  (precise method-level call site)`);
const recovered = bridged.includes("placeOrder") && (cliCallers as unknown[]).length === 0;
console.log(`  ${recovered ? "OK " : "XX "} bridge recovers placeOrder that the CLI drops`);
ok &&= recovered;

console.log(`\n${ok ? "All checks passed." : "Some checks FAILED."}`);
process.exit(ok ? 0 : 1);
