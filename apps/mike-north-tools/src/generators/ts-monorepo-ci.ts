import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { joinPathFragments, logger, type Tree } from "@nx/devkit";

export interface TsMonorepoCiOptions {
  /** Where the action is written, relative to the workspace root. */
  readonly directory?: string;
  /** Overwrite files edited since they were generated. */
  readonly force?: boolean;
}

/** Where the action goes when `directory` is not given. */
export const DEFAULT_DIRECTORY = ".github/actions/setup-ts-monorepo";

/** The file recording which generator and version wrote a directory. */
export const RECORD_FILE = ".generated.json";

interface Record {
  readonly files?: Readonly<Partial<globalThis.Record<string, string>>>;
}

const hash = (content: string): string =>
  createHash("sha256").update(content).digest("hex");

function toolsVersion(): string {
  const manifest = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8"),
  ) as { version: string };
  return manifest.version;
}

function validDirectory(directory: string): boolean {
  return (
    directory.replace(/^(\.\/)+/, "").replace(/\/+$/, "") !== "" &&
    directory !== "." &&
    !directory.startsWith("/") &&
    !directory.split(/[\\/]/).includes("..")
  );
}

/**
 * Makes sure the workspace has a local composite GitHub Action that sets up
 * pnpm, Node.js, the Nx cache and installs dependencies.
 *
 * A file is updated when it still matches what a previous run wrote, and left
 * alone, with a warning, when it was edited since (unless `force`). Files an
 * earlier run wrote that are no longer part of the template are removed if
 * unedited.
 */
export default function tsMonorepoCi(
  tree: Tree,
  options: TsMonorepoCiOptions,
): void {
  const directory = options.directory ?? DEFAULT_DIRECTORY;
  if (!validDirectory(directory)) {
    throw new Error(
      `directory must be a non-empty path inside the workspace, got "${directory}".`,
    );
  }
  const recordPath = joinPathFragments(directory, RECORD_FILE);
  const previous: Record = tree.exists(recordPath)
    ? (JSON.parse(tree.read(recordPath, "utf8") ?? "{}") as Record)
    : {};
  const previousHashes = previous.files ?? {};

  const templateDir = join(import.meta.dirname, "ts-monorepo-ci", "files");
  const generated = new Map<string, string>();
  for (const name of readdirSync(templateDir).sort()) {
    const content = readFileSync(join(templateDir, name), "utf8");
    const path = joinPathFragments(directory, name);
    const current = tree.exists(path) ? tree.read(path, "utf8") : null;
    const edited =
      current !== null &&
      current !== content &&
      hash(current) !== previousHashes[name];
    if (edited && options.force !== true) {
      logger.warn(
        `Left ${path} alone: it was edited since it was generated. Use --force to overwrite it.`,
      );
      // Keep the old hash (if any) so the file stays recognized as edited.
      const old = previousHashes[name];
      if (old !== undefined) generated.set(name, old);
      continue;
    }
    tree.write(path, content);
    generated.set(name, hash(content));
  }
  for (const [name, old] of Object.entries(previousHashes)) {
    // The record is repo content; only plain file names inside the directory.
    if (!/^[\w.-]+$/.test(name) || name === "." || name === "..") continue;
    if (generated.has(name) || old === undefined) continue;
    const path = joinPathFragments(directory, name);
    if (!tree.exists(path)) continue;
    const current = tree.read(path, "utf8") ?? "";
    if (hash(current) === old) tree.delete(path);
    else
      logger.warn(`Left ${path} alone: it was edited since it was generated.`);
  }
  tree.write(
    recordPath,
    `${JSON.stringify(
      {
        generator: "mike-north-tools:ts-monorepo-ci",
        version: toolsVersion(),
        options: { directory },
        files: Object.fromEntries(generated),
      },
      null,
      2,
    )}\n`,
  );
}
