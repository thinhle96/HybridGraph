// Phase 1 — NO CodeGraph. Models an agent that only has grep + Read:
// it scans raw source text for the query keywords and reads the enclosing
// symbol. It has no pre-built index, no semantic sense of intent, and no call
// graph, so it must scan every file and cannot follow cross-file relations.
//
// Symbols are discovered with a naive regex scanner (no CodeGraph involved) —
// the structure an agent reconstructs by eye when it opens a file.

import fs from "node:fs";
import path from "node:path";

export interface BaselineHit {
  name: string;
  filePath: string;
  startLine: number;
  score: number;
}

const KEYWORDS = new Set([
  "if", "for", "while", "switch", "catch", "return", "function", "constructor",
  "else", "do", "try", "new", "await", "yield", "typeof", "super",
]);

interface DeclLine {
  name: string;
  line: number; // 1-based
}

function listSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".codegraph") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listSourceFiles(full, acc);
    else if (/\.(ts|tsx|js|jsx)$/.test(entry.name)) acc.push(full);
  }
  return acc;
}

function scanDecls(text: string): DeclLine[] {
  const lines = text.split(/\r?\n/);
  const decls: DeclLine[] = [];
  const declRe =
    /^\s*(?:export\s+)?(?:default\s+)?(?:public\s+|private\s+|protected\s+|static\s+|async\s+)*(?:function\s+|class\s+|interface\s+|type\s+|enum\s+)?([a-zA-Z_$][\w$]*)\s*(?:[(<:=]|extends|implements)/;
  lines.forEach((ln, i) => {
    const m = ln.match(declRe);
    if (m && !KEYWORDS.has(m[1])) {
      // require it to look like a declaration, not a call/usage
      if (/\b(function|class|interface|type|enum|const|let|var)\b/.test(ln) ||
          /^\s*(?:public|private|protected|static|async)?\s*[a-zA-Z_$][\w$]*\s*\(/.test(ln)) {
        decls.push({ name: m[1], line: i + 1 });
      }
    }
  });
  return decls;
}

export function grepRetrieve(
  repoPath: string,
  query: string,
  topK: number,
): { ranked: BaselineHit[]; filesScanned: number } {
  const terms = query
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2);
  const files = listSourceFiles(repoPath);
  const hits: BaselineHit[] = [];

  for (const file of files) {
    const rel = path.relative(repoPath, file).replace(/\\/g, "/");
    const text = fs.readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    const decls = scanDecls(text);
    if (decls.length === 0) continue;
    // window for each decl = until next decl
    for (let d = 0; d < decls.length; d++) {
      const start = decls[d].line;
      const end = d + 1 < decls.length ? decls[d + 1].line - 1 : lines.length;
      const body = lines.slice(start - 1, end).join("\n").toLowerCase();
      let score = 0;
      for (const t of terms) {
        // count occurrences (grep-style), weight the declaration line's name
        const occ = body.split(t).length - 1;
        score += occ;
        if (decls[d].name.toLowerCase().includes(t)) score += 3;
      }
      if (score > 0) {
        hits.push({ name: decls[d].name, filePath: rel, startLine: start, score });
      }
    }
  }
  // dedup by (name, file): an agent that greps then reads sees one symbol once
  const best = new Map<string, BaselineHit>();
  for (const h of hits) {
    const key = `${h.filePath}#${h.name}`;
    const prev = best.get(key);
    if (!prev || h.score > prev.score) best.set(key, h);
  }
  const deduped = [...best.values()].sort((a, b) => b.score - a.score);
  return { ranked: deduped.slice(0, topK), filesScanned: files.length };
}
