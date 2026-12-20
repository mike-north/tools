import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Npm, TrustedPublisher } from "./npm-cli.ts";
import {
  findWorkspace,
  githubRepo,
  type WorkspacePackage,
} from "./workspace.ts";

/** The version a claim publishes. Real releases sort above it. */
export const PLACEHOLDER_VERSION = "0.0.0-development.0";
/** The dist-tag a claim publishes under, so `latest` is left alone. */
export const PLACEHOLDER_TAG = "development";
/**
 * The registry creates this version as soon as a first publish starts,
 * before 2FA completes, so it does not mean the name is claimed.
 */
export const STAGE_STUB_VERSION = "0.0.0-stage";

export interface ClaimOptions {
  /** Package names to limit to. Empty means every public package. */
  readonly packages: readonly string[];
  readonly addTrustedPublisher: boolean;
  /** Overrides the repository from package.json. */
  readonly repo?: string | undefined;
  readonly workflow: string;
  readonly environment?: string | undefined;
  readonly check: boolean;
  /** Without a terminal, how long to wait for a new package to appear. */
  readonly waitMinutes: number;
}

export interface ClaimDeps {
  readonly cwd: string;
  readonly npm: Npm;
  /** Asks on the terminal; undefined when there is no terminal. */
  readonly ask: (
    question: string,
    choices: readonly string[],
  ) => string | undefined;
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
  readonly pollMs?: number;
  readonly pollsPerRound?: number;
}

/**
 * - `claimed`: on npm before this run.
 * - `newly-claimed`: this run published the placeholder.
 * - `unclaimed`: not on npm (only with `--check`).
 */
type ClaimState = "claimed" | "newly-claimed" | "unclaimed";

/**
 * - `present`: a matching trusted publisher was already there.
 * - `added`: this run added it, and `npm trust list` shows it.
 * - `missing`: not there (with `--check`, or not visible after adding).
 * - `failed`: `npm trust github` failed.
 * - `no-repo`: no GitHub repository to trust.
 * - `skipped`: the package is not on npm, so it cannot have one yet.
 */
type PublisherState =
  "present" | "added" | "missing" | "failed" | "no-repo" | "skipped";

interface PackageReport {
  readonly name: string;
  readonly dir: string;
  readonly claim: ClaimState;
  /** Null unless `--add-trusted-publisher` was passed. */
  readonly trustedPublisher: {
    readonly state: PublisherState;
    readonly repo: string | null;
    readonly workflow: string;
    readonly environment: string | null;
    readonly detail?: string;
  } | null;
  readonly ready: boolean;
}

export interface ClaimReport {
  readonly root: string;
  readonly npmUser: string | null;
  readonly check: boolean;
  readonly packages: readonly PackageReport[];
}

/** Whether the registry has a real version, not just the staging stub. */
function isClaimed(npm: Npm, name: string): boolean {
  return (npm.versions(name) ?? []).some((v) => v !== STAGE_STUB_VERSION);
}

function selectPackages(
  all: readonly WorkspacePackage[],
  names: readonly string[],
): WorkspacePackage[] {
  if (names.length === 0) return [...all];
  const unknown = names.filter((n) => !all.some((p) => p.name === n));
  if (unknown.length > 0) {
    const known = all.map((p) => p.name).join(", ") || "(none)";
    throw new Error(
      `Not a public package in this workspace: ${unknown.join(", ")}. Public packages: ${known}.`,
    );
  }
  return all.filter((p) => names.includes(p.name));
}

function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (typeof value === "object" && value !== null)
    return Object.values(value).flatMap(stringsIn);
  return [];
}

/**
 * Whether `npm trust list --json` output has a config for this repository
 * and workflow file (and environment, when one is given). Permissions are
 * not compared: the registry adds its own.
 */
export function hasPublisher(
  configs: unknown,
  publisher: TrustedPublisher,
): boolean {
  const entries = Array.isArray(configs) ? configs : [configs];
  const repo = publisher.repo.toLowerCase();
  return entries.some((entry) => {
    const strings = stringsIn(entry);
    const lower = strings.map((s) => s.toLowerCase());
    return (
      lower.some((s) => s === repo || s.endsWith(`/${repo}`)) &&
      strings.some(
        (s) => s === publisher.workflow || s.endsWith(`/${publisher.workflow}`),
      ) &&
      (publisher.environment === undefined ||
        strings.includes(publisher.environment))
    );
  });
}

export async function claim(
  options: ClaimOptions,
  deps: ClaimDeps,
): Promise<ClaimReport> {
  const { npm, log, ask } = deps;
  const pollMs = deps.pollMs ?? 10_000;
  const pollsPerRound = deps.pollsPerRound ?? 12;
  const workspace = findWorkspace(deps.cwd);
  const packages = selectPackages(workspace.packages, options.packages);
  const rootRepository = workspace.rootManifest.repository;

  let npmUser = npm.whoami() ?? null;
  const needsLogin = !options.check || options.addTrustedPublisher;
  if (npmUser === null && needsLogin && packages.length > 0) {
    if (options.check)
      throw new Error(
        "Not logged in to npm, which `npm trust list` needs. Run `npm login`, or run without --check to log in.",
      );
    log("Logging in to npm (a browser window will open)…");
    if (!npm.login()) throw new Error("npm login failed.");
    npmUser = npm.whoami() ?? null;
    if (npmUser === null)
      throw new Error("Still not logged in after npm login.");
  }
  if (npmUser !== null) log(`Logged in to npm as ${npmUser}.`);

  async function waitUntilClaimed(name: string): Promise<void> {
    const started = Date.now();
    for (;;) {
      log(`  waiting for ${name} to appear on the registry…`);
      for (let i = 0; i < pollsPerRound; i++) {
        if (isClaimed(npm, name)) return;
        await deps.sleep(pollMs);
      }
      const minutes = (pollMs * pollsPerRound) / 60_000;
      const choice = ask(
        `  ${name} is not visible yet. [w]ait ${String(minutes)} more minutes or [q]uit (re-run later to continue)?`,
        ["w", "q"],
      );
      if (choice === "q")
        throw new Error(
          `Stopped while waiting for ${name}. Re-run to continue; finished steps are skipped.`,
        );
      if (
        choice === undefined &&
        Date.now() - started >= options.waitMinutes * 60_000
      ) {
        throw new Error(
          `${name} is still not visible on npm after ${String(options.waitMinutes)} minutes. Re-run to continue; finished steps are skipped.`,
        );
      }
    }
  }

  async function publishPlaceholder(pkg: WorkspacePackage): Promise<void> {
    for (;;) {
      log(
        `  publishing placeholder ${PLACEHOLDER_VERSION} (tag ${PLACEHOLDER_TAG})…`,
      );
      const dir = mkdtempSync(join(tmpdir(), "npm-claim-"));
      let published: boolean;
      try {
        const repo = githubRepo(pkg.manifest.repository ?? rootRepository);
        writeFileSync(
          join(dir, "package.json"),
          `${JSON.stringify(
            {
              name: pkg.name,
              version: PLACEHOLDER_VERSION,
              description:
                `Placeholder that claims the name. ${pkg.manifest.description ?? ""}`.trim(),
              license: pkg.manifest.license,
              repository: pkg.manifest.repository ?? rootRepository,
            },
            null,
            2,
          )}\n`,
        );
        writeFileSync(
          join(dir, "README.md"),
          `# ${pkg.name}\n\nPlaceholder that claims the name.${repo === undefined ? "" : ` Real releases come from https://github.com/${repo}.`}\n`,
        );
        published = npm.publish(dir, PLACEHOLDER_TAG);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
      if (published) return waitUntilClaimed(pkg.name);
      // A publish that went through but is not visible yet fails again
      // here (the version exists), so offer to wait instead of giving up.
      const choice = ask(
        "  Publishing failed. If it was already published, [w]ait for it to appear; or [r]etry, or [q]uit?",
        ["w", "r", "q"],
      );
      if (choice === "w") return waitUntilClaimed(pkg.name);
      if (choice === "r") continue;
      if (choice === undefined && isClaimed(npm, pkg.name)) return;
      throw new Error(`Publishing the ${pkg.name} placeholder failed.`);
    }
  }

  function listPublishers(name: string): unknown {
    let listed = npm.trustList(name);
    if (!listed.ok && listed.needsOtp) {
      log(`  npm needs 2FA to list ${name}'s trusted publishers.`);
      if (npm.trustListInteractive(name)) listed = npm.trustList(name);
    }
    if (!listed.ok)
      throw new Error(`npm trust list ${name} failed:\n${listed.error}`);
    return listed.configs;
  }

  async function ensurePublisher(
    pkg: WorkspacePackage,
  ): Promise<NonNullable<PackageReport["trustedPublisher"]>> {
    const repo =
      options.repo ??
      githubRepo(pkg.manifest.repository) ??
      githubRepo(rootRepository);
    const base = {
      repo: repo ?? null,
      workflow: options.workflow,
      environment: options.environment ?? null,
    };
    if (repo === undefined)
      return {
        ...base,
        state: "no-repo",
        detail:
          "No GitHub repository in package.json `repository`. Pass --repo owner/name.",
      };
    const publisher: TrustedPublisher = {
      repo,
      workflow: options.workflow,
      environment: options.environment,
    };
    const label = `${repo} → ${options.workflow}${options.environment === undefined ? "" : ` (environment ${options.environment})`}`;
    if (hasPublisher(listPublishers(pkg.name), publisher))
      return { ...base, state: "present" };
    if (options.check) return { ...base, state: "missing" };
    log(`  adding trusted publisher ${label}…`);
    if (!npm.trustGithub(pkg.name, publisher))
      return {
        ...base,
        state: "failed",
        detail:
          "npm trust github failed. A 409 Conflict means an existing config overlaps this one; see npm trust list.",
      };
    await deps.sleep(2000);
    return hasPublisher(listPublishers(pkg.name), publisher)
      ? { ...base, state: "added" }
      : {
          ...base,
          state: "missing",
          detail: "Added, but npm trust list does not show it yet.",
        };
  }

  const reports: PackageReport[] = [];
  for (const pkg of packages) {
    log(`── ${pkg.name}`);
    let state: ClaimState = "claimed";
    if (!isClaimed(npm, pkg.name)) {
      if (options.check) {
        state = "unclaimed";
      } else {
        await publishPlaceholder(pkg);
        state = "newly-claimed";
      }
    }
    log(`  claimed: ${state === "unclaimed" ? "no" : "yes"}`);
    let trustedPublisher: PackageReport["trustedPublisher"] = null;
    if (options.addTrustedPublisher) {
      trustedPublisher =
        state === "unclaimed"
          ? {
              state: "skipped",
              repo: null,
              workflow: options.workflow,
              environment: options.environment ?? null,
              detail: "Not on npm yet.",
            }
          : await ensurePublisher(pkg);
      log(`  trusted publisher: ${trustedPublisher.state}`);
    }
    reports.push({
      name: pkg.name,
      dir: pkg.dir,
      claim: state,
      trustedPublisher,
      ready:
        state !== "unclaimed" &&
        (trustedPublisher === null ||
          trustedPublisher.state === "present" ||
          trustedPublisher.state === "added"),
    });
  }
  return {
    root: workspace.root,
    npmUser,
    check: options.check,
    packages: reports,
  };
}

export function renderClaim(report: ClaimReport): string {
  if (report.packages.length === 0)
    return `No public packages in ${report.root}.`;
  const lines = report.packages.map((p) => {
    const claimText = {
      claimed: "claimed",
      "newly-claimed": `claimed now (${PLACEHOLDER_VERSION})`,
      unclaimed: "not claimed",
    }[p.claim];
    const tp = p.trustedPublisher;
    const tpText =
      tp === null
        ? ""
        : `; trusted publisher ${tp.state}${tp.repo === null ? "" : ` (${tp.repo} → ${tp.workflow})`}${tp.detail === undefined ? "" : `: ${tp.detail}`}`;
    return `${p.ready ? "✓" : "✗"} ${p.name}: ${claimText}${tpText}`;
  });
  const done = report.packages.every((p) => p.ready);
  lines.push(
    "",
    done
      ? "All packages are ready."
      : report.check
        ? "Run without --check to finish."
        : "Some packages are not ready.",
  );
  return lines.join("\n");
}
