// Stage (E) — optional grounded answer generation with Claude.
//
// This is the only part of the pipeline that needs a network/API key. It is
// loaded lazily and only when ANTHROPIC_API_KEY is set, so the retrieval
// pipeline and the whole 3-phase benchmark run 100% offline without it.
//
// The retrieved, citeable context is passed to Claude; the model is asked to
// answer strictly from that context with file:line citations (anti-hallucination,
// per the report's Mục 5.6).

const SYSTEM = [
  "You are a code assistant answering questions about a codebase.",
  "Answer ONLY from the provided context. If the context is insufficient, say so.",
  "Cite the supporting symbols as `file:line` from the context.",
  "Be concise and concrete.",
].join(" ");

export async function generateAnswer(
  question: string,
  contextMarkdown: string,
): Promise<string> {
  let Anthropic: any;
  try {
    Anthropic = (await import("@anthropic-ai/sdk")).default;
  } catch {
    return "[@anthropic-ai/sdk not installed — run `npm i @anthropic-ai/sdk` to enable answer generation]";
  }
  const client = new Anthropic();
  const response = await client.messages.create({
    model: "claude-opus-4-8",
    max_tokens: 16000,
    thinking: { type: "adaptive" },
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `# Context\n${contextMarkdown}\n\n# Question\n${question}`,
      },
    ],
  });
  return response.content
    .filter((b: { type: string }) => b.type === "text")
    .map((b: { text: string }) => b.text)
    .join("\n");
}
