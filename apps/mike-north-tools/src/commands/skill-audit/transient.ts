import Anthropic from "@anthropic-ai/sdk";

export interface TransientHit {
  readonly line: number;
  readonly text: string;
}

/** About this many characters of numbered lines go to the model per file. */
const MAX_TRANSIENT_CHARS = 40_000;

const SYSTEM = `You review an agent skill file (Markdown). Skills must hold durable guidance. List the lines that hold transient content: task lists or TODOs, dated status updates, "this week"/"currently"/"right now" style time-bound statements, or work-in-progress notes. Reply with only a JSON array of {"line": <1-based line number>, "text": "<short reason>"}. Reply [] if there are none.`;

/**
 * Pulls `[{line, text}]` out of a reply. Prose around the array is fine;
 * anything unparseable counts as no hits.
 */
export function parseHits(reply: string): TransientHit[] {
  const match = /\[[\s\S]*\]/.exec(reply);
  if (match === null) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[0]);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.flatMap((item: unknown): TransientHit[] => {
    if (typeof item !== "object" || item === null) return [];
    const { line, text } = item as { line?: unknown; text?: unknown };
    if (typeof line !== "number" || !Number.isInteger(line) || line < 1) {
      return [];
    }
    if (typeof text !== "string") return [];
    return [{ line, text: text.slice(0, 200) }];
  });
}

/** Numbered lines, cut at a line boundary near the limit. */
export function numberLines(content: string): {
  text: string;
  truncated: boolean;
} {
  const out: string[] = [];
  let length = 0;
  const lines = content.split(/\r?\n/);
  for (const [i, line] of lines.entries()) {
    const numbered = `${String(i + 1)}: ${line}`;
    if (length + numbered.length + 1 > MAX_TRANSIENT_CHARS && out.length > 0) {
      return { text: out.join("\n"), truncated: true };
    }
    out.push(numbered);
    length += numbered.length + 1;
  }
  return { text: out.join("\n"), truncated: false };
}

export interface TransientChecker {
  check(content: string): Promise<TransientHit[]>;
}

export function transientChecker(options: {
  readonly apiKey: string;
  readonly model: string;
  readonly baseURL: string | undefined;
}): TransientChecker {
  const client = new Anthropic({
    apiKey: options.apiKey,
    ...(options.baseURL === undefined ? {} : { baseURL: options.baseURL }),
  });
  return {
    async check(content) {
      const { text } = numberLines(content);
      let response: Anthropic.Message;
      try {
        response = await client.messages.create({
          model: options.model,
          max_tokens: 4096,
          output_config: { effort: "low" },
          system: SYSTEM,
          messages: [{ role: "user", content: text }],
        });
      } catch (error) {
        if (error instanceof Anthropic.APIError) {
          throw new Error(
            `Anthropic API error${error.status === undefined ? "" : ` ${String(error.status)}`} for the transient check: ${error.message}`,
            { cause: error },
          );
        }
        throw error;
      }
      const reply = response.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("\n");
      return parseHits(reply);
    },
  };
}
