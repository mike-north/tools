// Publishes a placeholder version of each public workspace package that is
// not on npm yet, so trusted publishing can be configured for it. Runs on a
// machine logged in to npm (`npm login`), not in CI.
//
//   node scripts/bootstrap-npm.ts             # list what would be published
//   node scripts/bootstrap-npm.ts --publish   # publish the placeholders
//   node scripts/bootstrap-npm.ts --publish --trust
//                                             # also run `npm trust github`
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

const PLACEHOLDER_VERSION = "0.0.0-development.0";
const DIST_TAG = "bootstrap";
const WORKFLOW = "release.yml";
const REPO = "mike-north/tools";

interface Manifest {
  readonly name: string;
  readonly private?: boolean;
  readonly description?: string;
  readonly license?: string;
  readonly repository?: unknown;
}

const { values } = parseArgs({
  options: {
    publish: { type: "boolean", default: false },
    trust: { type: "boolean", default: false },
  },
});

const root = new URL("../", import.meta.url);
const manifests: Manifest[] = ["apps", "libs"].flatMap((group) =>
  readdirSync(new URL(`${group}/`, root)).map(
    (dir) =>
      JSON.parse(
        readFileSync(new URL(`${group}/${dir}/package.json`, root), "utf8"),
      ) as Manifest,
  ),
);

function exists(name: string): boolean {
  try {
    execFileSync("npm", ["view", name, "name"], { stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

for (const manifest of manifests.filter((m) => m.private !== true)) {
  const { name } = manifest;
  if (exists(name)) {
    console.log(`${name}: already on npm`);
  } else if (!values.publish) {
    console.log(
      `${name}: would publish ${PLACEHOLDER_VERSION} (pass --publish)`,
    );
  } else {
    const dir = mkdtempSync(join(tmpdir(), "bootstrap-npm-"));
    try {
      writeFileSync(
        join(dir, "package.json"),
        `${JSON.stringify(
          {
            name,
            version: PLACEHOLDER_VERSION,
            description:
              `Placeholder for trusted publishing. ${manifest.description ?? ""}`.trim(),
            license: manifest.license,
            repository: manifest.repository,
          },
          null,
          2,
        )}\n`,
      );
      writeFileSync(
        join(dir, "README.md"),
        `# ${name}\n\nPlaceholder. Real releases come from https://github.com/${REPO}.\n`,
      );
      execFileSync(
        "npm",
        ["publish", "--access", "public", "--tag", DIST_TAG],
        { cwd: dir, stdio: "inherit" },
      );
      console.log(`${name}: published ${PLACEHOLDER_VERSION}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  if (values.trust) {
    execFileSync(
      "npm",
      [
        "trust",
        "github",
        name,
        "--file",
        WORKFLOW,
        "--repo",
        REPO,
        "--allow-publish",
        "--yes",
      ],
      { stdio: "inherit" },
    );
  }
}
