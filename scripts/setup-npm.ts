// One-time npm setup for trusted publishing, run on a laptop by a package
// owner. For every public workspace package it:
//   1. logs in to npm if needed (browser),
//   2. publishes a placeholder version if the package is not on npm yet,
//   3. adds a GitHub Actions trusted publisher for release.yml,
//   4. verifies the trusted publisher is there.
// The only manual steps are npm's browser login and 2FA prompts.
// Safe to re-run: finished steps are skipped.
//
//   pnpm setup-npm            # do everything
//   pnpm setup-npm --check    # report status, change nothing
import { execFileSync, spawnSync } from "node:child_process";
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
const DIST_TAG = "development";
const WORKFLOW = "release.yml";
const REPO = "mike-north/tools";
/** `npm trust` needs this npm version or later. */
const MIN_NPM: readonly [number, number] = [11, 15];

interface Manifest {
  readonly name: string;
  readonly private?: boolean;
  readonly description?: string;
  readonly license?: string;
  readonly repository?: unknown;
}

const { values } = parseArgs({
  options: { check: { type: "boolean", default: false } },
});
const checkOnly = values.check;

function npmCommand(): readonly string[] {
  const version = execFileSync("npm", ["--version"], {
    encoding: "utf8",
  }).trim();
  const [major = 0, minor = 0] = version.split(".").map(Number);
  if (major > MIN_NPM[0] || (major === MIN_NPM[0] && minor >= MIN_NPM[1]))
    return ["npm"];
  console.log(
    `npm ${version} is older than ${MIN_NPM.join(".")}; using npx npm@latest.`,
  );
  return ["npx", "--yes", "npm@latest"];
}

const NPM = npmCommand();

/** Runs npm with the terminal attached, so login and 2FA prompts work. */
function npmInteractive(args: readonly string[], cwd?: string): boolean {
  const [cmd = "npm", ...pre] = NPM;
  return (
    spawnSync(cmd, [...pre, ...args], { stdio: "inherit", cwd }).status === 0
  );
}

/** Runs npm quietly and returns stdout, or undefined on failure. */
function npmQuiet(args: readonly string[]): string | undefined {
  const [cmd = "npm", ...pre] = NPM;
  const result = spawnSync(cmd, [...pre, ...args], { encoding: "utf8" });
  return result.status === 0 ? result.stdout : undefined;
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function fail(message: string): never {
  console.error(`\n✗ ${message}`);
  process.exit(1);
}

const root = new URL("../", import.meta.url);
const packages: Manifest[] = ["apps", "libs"]
  .flatMap((group) =>
    readdirSync(new URL(`${group}/`, root)).map(
      (dir) =>
        JSON.parse(
          readFileSync(new URL(`${group}/${dir}/package.json`, root), "utf8"),
        ) as Manifest,
    ),
  )
  .filter((m) => m.private !== true);

// 1. Login
let user = npmQuiet(["whoami"])?.trim();
if (user === undefined) {
  if (checkOnly) fail("Not logged in to npm. Run without --check to log in.");
  console.log("Logging in to npm (a browser window will open)…");
  if (!npmInteractive(["login", "--auth-type=web"])) fail("npm login failed.");
  user =
    npmQuiet(["whoami"])?.trim() ??
    fail("Still not logged in after npm login.");
}
console.log(`Logged in to npm as ${user}.\n`);

function onNpm(name: string): boolean {
  return npmQuiet(["view", name, "name"]) !== undefined;
}

function publishPlaceholder(manifest: Manifest): void {
  const dir = mkdtempSync(join(tmpdir(), "setup-npm-"));
  try {
    writeFileSync(
      join(dir, "package.json"),
      `${JSON.stringify(
        {
          name: manifest.name,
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
      `# ${manifest.name}\n\nPlaceholder. Real releases come from https://github.com/${REPO}.\n`,
    );
    if (
      !npmInteractive(["publish", "--access", "public", "--tag", DIST_TAG], dir)
    ) {
      fail(`Publishing the ${manifest.name} placeholder failed.`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // The registry can take a moment before the new package is visible.
  for (let i = 0; i < 12 && !onNpm(manifest.name); i++) sleep(10_000);
  if (!onNpm(manifest.name))
    fail(`${manifest.name} is still not visible on npm after publishing.`);
}

type TrustState = "ours" | "none" | "other";

function trustState(name: string): { state: TrustState; raw: string } {
  const raw = npmQuiet(["trust", "list", name, "--json"]) ?? "";
  const text = raw.trim();
  if (text === "" || text === "[]" || text === "{}")
    return { state: "none", raw };
  const ours = text.includes(WORKFLOW) && text.includes(REPO);
  return { state: ours ? "ours" : "other", raw };
}

const summary: string[] = [];
for (const manifest of packages) {
  const { name } = manifest;
  console.log(`── ${name}`);

  // 2. Placeholder
  if (onNpm(name)) {
    console.log("   on npm: yes");
  } else if (checkOnly) {
    console.log("   on npm: no");
    summary.push(`${name}: not on npm`);
    continue;
  } else {
    console.log(
      `   publishing placeholder ${PLACEHOLDER_VERSION} (tag ${DIST_TAG})…`,
    );
    publishPlaceholder(manifest);
    console.log("   on npm: yes");
  }

  // 3. Trusted publisher
  let trust = trustState(name);
  if (trust.state === "other") {
    console.log(
      `   trusted publisher: a different one is configured:\n${trust.raw}`,
    );
    summary.push(
      `${name}: different trusted publisher (revoke it with npm trust revoke, then re-run)`,
    );
    continue;
  }
  if (trust.state === "none" && !checkOnly) {
    console.log(`   adding trusted publisher ${REPO} → ${WORKFLOW}…`);
    if (
      !npmInteractive([
        "trust",
        "github",
        name,
        "--file",
        WORKFLOW,
        "--repo",
        REPO,
        "--allow-publish",
        "--yes",
      ])
    ) {
      fail(`npm trust github failed for ${name}.`);
    }
    sleep(2000);
    trust = trustState(name);
  }

  // 4. Verify
  console.log(
    `   trusted publisher: ${trust.state === "ours" ? `${REPO} → ${WORKFLOW}` : "not configured"}`,
  );
  summary.push(
    `${name}: ${trust.state === "ours" ? "ready" : "trusted publisher missing"}`,
  );
}

console.log(`\n${summary.join("\n")}`);
if (!summary.every((line) => line.endsWith(": ready"))) process.exit(1);
console.log(
  "\nAll packages are ready for trusted publishing from release.yml.",
);
