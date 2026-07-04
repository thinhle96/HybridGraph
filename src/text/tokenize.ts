// Tokenization for code identifiers and natural-language queries.
// Splits camelCase / snake_case / kebab, lowercases, drops stopwords, and
// applies a tiny stemmer so "charges"/"charging"/"charged" -> "charge".

const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "to", "of", "in", "on", "for",
  "and", "or", "we", "do", "does", "did", "how", "what", "where", "which",
  "when", "who", "i", "it", "this", "that", "with", "from", "by", "be", "as",
  "at", "our", "us", "you", "your", "their", "they", "them", "function",
  "method", "class", "code", "call", "called", "calls",
]);

function splitIdentifier(token: string): string[] {
  return token
    // camelCase boundary
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    // acronym boundary (HTTPServer -> HTTP Server)
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean);
}

/** Very small Porter-ish stemmer: enough to fold common code/English forms. */
export function stem(w: string): string {
  let s = w.toLowerCase();
  if (s.length <= 3) return s;
  for (const suf of ["ization", "isation", "ements", "ement", "ssing", "sses",
    "ies", "ing", "ed", "es", "s", "er", "or", "al", "ly"]) {
    if (s.endsWith(suf) && s.length - suf.length >= 3) {
      s = s.slice(0, -suf.length);
      break;
    }
  }
  // normalise a couple of code-ish endings
  if (s.endsWith("e") && s.length > 4) s = s.slice(0, -1);
  return s;
}

export function tokenize(text: string): string[] {
  if (!text) return [];
  const raw = text.split(/\s+/).flatMap(splitIdentifier);
  const out: string[] = [];
  for (const t of raw) {
    const low = t.toLowerCase();
    if (low.length < 2) continue;
    if (STOPWORDS.has(low)) continue;
    out.push(stem(low));
  }
  return out;
}
