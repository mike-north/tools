import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Rule } from "./rules.ts";

const MAX_FILE_BYTES = 512 * 1024;
const SKIP_DIRS = new Set([".git", "node_modules"]);

export interface Secret {
  readonly file: string;
  readonly line: number;
  readonly rule: string;
}

export interface SkippedFile {
  readonly file: string;
  readonly reason: "binary" | "too-large";
}

interface ScanFile {
  /** Path relative to the working directory, as reported. */
  readonly file: string;
  readonly text: string;
}

export interface Listing {
  readonly files: readonly ScanFile[];
  readonly skipped: readonly SkippedFile[];
}

/**
 * Reads every text file under `root`, skipping `.git`, `node_modules`,
 * files over 512 KB, and binary files (any NUL byte). Symlinks to files are
 * read; symlinks to directories are not followed, so a link cannot loop.
 */
export function readTree(root: string, cwd: string): Listing {
  const files: ScanFile[] = [];
  const skipped: SkippedFile[] = [];
  const walk = (dir: string): void => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) walk(path);
        continue;
      }
      if (!entry.isFile() && !entry.isSymbolicLink()) continue;
      let size: number;
      try {
        const stat = statSync(path);
        if (!stat.isFile()) continue;
        size = stat.size;
      } catch {
        continue; // Dangling symlink.
      }
      const file = relative(cwd, path);
      if (size > MAX_FILE_BYTES) {
        skipped.push({ file, reason: "too-large" });
        continue;
      }
      const bytes = readFileSync(path);
      if (bytes.includes(0)) {
        skipped.push({ file, reason: "binary" });
        continue;
      }
      files.push({ file, text: bytes.toString("utf8") });
    }
  };
  walk(root);
  return { files, skipped };
}

/** One finding per (line, rule). Never carries the matched text. */
export function scanText(
  file: string,
  text: string,
  rules: readonly Rule[],
): Secret[] {
  const secrets: Secret[] = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const rule of rules) {
      if (rule.regex.test(line)) {
        secrets.push({ file, line: i + 1, rule: rule.name });
      }
    }
  });
  return secrets;
}
