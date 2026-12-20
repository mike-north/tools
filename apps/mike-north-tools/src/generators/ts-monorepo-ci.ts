import { readFileSync } from "node:fs";
import { join } from "node:path";
import { generateFiles, joinPathFragments, type Tree } from "@nx/devkit";

export interface TsMonorepoCiOptions {
  /** Where the action is written, relative to the workspace root. */
  readonly directory?: string;
}

/** Where the action goes when `directory` is not given. */
export const DEFAULT_DIRECTORY = ".github/actions/setup-ts-monorepo";

/** The file recording which generator and version wrote a directory. */
export const RECORD_FILE = ".generated.json";

function toolsVersion(): string {
  const manifest = JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "..", "package.json"), "utf8"),
  ) as { version: string };
  return manifest.version;
}

/**
 * Makes sure the workspace has a local composite GitHub Action that sets up
 * pnpm, Node.js, the Nx cache and installs dependencies. Files that already
 * exist are overwritten with this version's output.
 */
export default function tsMonorepoCi(
  tree: Tree,
  options: TsMonorepoCiOptions,
): void {
  const directory = options.directory ?? DEFAULT_DIRECTORY;
  generateFiles(
    tree,
    join(import.meta.dirname, "ts-monorepo-ci", "files"),
    directory,
    {},
  );
  tree.write(
    joinPathFragments(directory, RECORD_FILE),
    `${JSON.stringify(
      {
        generator: "mike-north-tools:ts-monorepo-ci",
        version: toolsVersion(),
        options: { directory },
      },
      null,
      2,
    )}\n`,
  );
}
