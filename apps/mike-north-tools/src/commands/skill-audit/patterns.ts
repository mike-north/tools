import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/**
 * The secrets-patterns-db commit this release scans with. Bumping it is a
 * deliberate one-line change.
 */
export const PINNED_PATTERNS_REF = "24984df1a3f78475132ed183cebce4452b601161";

const FULL_SHA = /^[0-9a-f]{40}$/;

export function isFullSha(ref: string): boolean {
  return FULL_SHA.test(ref);
}

type Env = Readonly<Record<string, string | undefined>>;

function patternsUrl(ref: string): string {
  return `https://raw.githubusercontent.com/mazen160/secrets-patterns-db/${ref}/db/rules-stable.yml`;
}

/** Per-user cache. Never inside the scanned repo: the patterns are not ours to vendor. */
function cacheFile(ref: string, env: Env): string {
  const base =
    env["XDG_CACHE_HOME"] ?? join(env["HOME"] ?? homedir(), ".cache");
  return join(
    base,
    "mike-north-tools",
    "secrets-patterns-db",
    ref,
    "rules-stable.yml",
  );
}

export type PatternsSource = "file" | "cache" | "fetch";

export interface PatternsText {
  readonly text: string;
  readonly source: PatternsSource;
}

export interface ResolvePatternsOptions {
  readonly ref: string;
  readonly file: string | undefined;
  readonly cwd: string;
  readonly env: Env;
  /** Whether cached text is usable; a bad cache entry is fetched again. */
  readonly isUsable: (text: string) => boolean;
}

/**
 * Reads the rules from `file`, or from the user cache, or fetches them at
 * `ref`. Throws when they cannot be had, so a scan never passes for lack of
 * rules.
 */
export async function resolvePatterns(
  options: ResolvePatternsOptions,
): Promise<PatternsText> {
  const { ref, file, cwd, env, isUsable } = options;
  if (file !== undefined) {
    return { text: readFileSync(resolve(cwd, file), "utf8"), source: "file" };
  }
  const cached = cacheFile(ref, env);
  try {
    const text = readFileSync(cached, "utf8");
    if (isUsable(text)) return { text, source: "cache" };
  } catch {
    // Not cached yet.
  }
  const url = patternsUrl(ref);
  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not fetch patterns from ${url}: ${reason}`, {
      cause: error,
    });
  }
  if (!response.ok) {
    throw new Error(
      `Could not fetch patterns from ${url}: HTTP ${String(response.status)}`,
    );
  }
  const text = await response.text();
  try {
    mkdirSync(join(cached, ".."), { recursive: true });
    const temp = `${cached}.${String(process.pid)}.tmp`;
    writeFileSync(temp, text);
    renameSync(temp, cached);
  } catch {
    // A cache that cannot be written only costs a fetch next time.
  }
  return { text, source: "fetch" };
}
