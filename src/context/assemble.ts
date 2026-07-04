// Stage (D/E) tail: assemble retrieved symbols into a compact, citeable
// context block — the equivalent of CodeGraph's buildContext(), grouped by file
// with file:line citations so a downstream LLM can ground its answer.

import fs from "node:fs";
import path from "node:path";
import type { CgNode, ScoredNode } from "../types.js";

/** Rough token estimate (~4 chars/token) — good enough for budgeting. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function readSource(repoPath: string, node: CgNode): string | null {
  try {
    const abs = path.join(repoPath, node.filePath);
    const lines = fs.readFileSync(abs, "utf8").split(/\r?\n/);
    return lines.slice(node.startLine - 1, node.endLine).join("\n");
  } catch {
    return null;
  }
}

export function assembleContext(
  repoPath: string,
  ranked: ScoredNode[],
  opts: { includeSource: boolean; budgetTokens: number },
): { markdown: string; tokens: number; filesTouched: number } {
  const byFile = new Map<string, ScoredNode[]>();
  for (const r of ranked) {
    (byFile.get(r.node.filePath) ?? byFile.set(r.node.filePath, []).get(r.node.filePath)!).push(r);
  }

  let md = "";
  let tokens = 0;
  const files = new Set<string>();
  for (const [file, items] of byFile) {
    let block = `\n#### ${file}\n`;
    for (const r of items) {
      const n = r.node;
      const head = `- \`${n.name}\` (${n.kind}) — ${file}:${n.startLine}` +
        (n.signature ? ` ${n.signature}` : "") +
        (r.reasons.length ? `  [${r.reasons.join(", ")}]` : "");
      block += head + "\n";
      if (opts.includeSource) {
        const src = readSource(repoPath, n);
        if (src) block += "```ts\n" + src + "\n```\n";
      }
    }
    const blockTokens = approxTokens(block);
    if (tokens + blockTokens > opts.budgetTokens && md.length > 0) break;
    md += block;
    tokens += blockTokens;
    files.add(file);
  }
  return { markdown: md.trim(), tokens, filesTouched: files.size };
}
