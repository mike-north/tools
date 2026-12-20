import { parse } from "yaml";

export const CONFIDENCES = ["low", "medium", "high"] as const;
export type Confidence = (typeof CONFIDENCES)[number];

const RANK: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

function isConfidence(value: unknown): value is Confidence {
  return typeof value === "string" && value in RANK;
}

export interface Rule {
  readonly name: string;
  readonly regex: RegExp;
}

export interface LoadedRules {
  readonly rules: readonly Rule[];
  /** Entries at or above the confidence floor that could not be used. */
  readonly skipped: number;
}

interface PatternEntry {
  readonly pattern?: {
    readonly name?: unknown;
    readonly regex?: unknown;
    readonly confidence?: unknown;
  };
}

/**
 * Parses secrets-patterns-db `rules-stable.yml`. Entries below `min`
 * confidence are left out. Malformed entries and regexes that JavaScript
 * cannot compile are skipped and counted, never fatal. A leading `(?i)`
 * becomes the `i` flag.
 */
export function loadRules(yamlText: string, min: Confidence): LoadedRules {
  const doc = parse(yamlText) as { patterns?: unknown } | null;
  const entries = Array.isArray(doc?.patterns)
    ? (doc.patterns as PatternEntry[])
    : [];
  const rules: Rule[] = [];
  let skipped = 0;
  for (const entry of entries) {
    const p = entry.pattern;
    if (
      typeof p?.name !== "string" ||
      typeof p.regex !== "string" ||
      p.name === "" ||
      p.regex === "" ||
      !isConfidence(p.confidence)
    ) {
      skipped++;
      continue;
    }
    if (RANK[p.confidence] < RANK[min]) continue;
    const insensitive = p.regex.startsWith("(?i)");
    try {
      rules.push({
        name: p.name,
        regex: new RegExp(
          insensitive ? p.regex.slice(4) : p.regex,
          insensitive ? "i" : "",
        ),
      });
    } catch {
      skipped++;
    }
  }
  return { rules, skipped };
}
