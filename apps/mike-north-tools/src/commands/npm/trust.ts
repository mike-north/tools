import type { TrustedPublisher } from "./npm-cli.ts";
import {
  ensureLoggedIn,
  isOnNpm,
  selectPackages,
  type Session,
} from "./session.ts";
import { findWorkspace, githubRepo } from "../../workspace/workspace.ts";

export interface TrustEnsureOptions {
  readonly packages: readonly string[];
  /** Every public workspace package. */
  readonly all: boolean;
  /** Overrides the repository from package.json. */
  readonly repository?: string | undefined;
  /** One trusted publisher is ensured per workflow file. */
  readonly workflows: readonly string[];
  readonly environment?: string | undefined;
  readonly dryRun: boolean;
}

/**
 * - `present`: a matching trusted publisher was already there.
 * - `added`: this run added it, and `npm trust list` shows it.
 * - `would-add`: missing; `--dry-run` added nothing.
 * - `failed`: `npm trust github` failed, or the new one is not listed.
 * - `no-repository`: no GitHub repository to trust.
 * - `not-on-npm`: the package does not exist on npm yet.
 */
type PublisherState =
  "present" | "added" | "would-add" | "failed" | "no-repository" | "not-on-npm";

interface PublisherResult {
  readonly workflow: string;
  readonly repository: string | null;
  readonly environment: string | null;
  readonly state: PublisherState;
  readonly detail?: string;
}

export interface TrustEnsureReport {
  readonly root: string;
  readonly npmUser: string | null;
  readonly dryRun: boolean;
  readonly packages: readonly {
    readonly name: string;
    readonly dir: string;
    readonly publishers: readonly PublisherResult[];
  }[];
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
    return (
      strings.some((s) => {
        const lower = s.toLowerCase();
        return lower === repo || lower.endsWith(`/${repo}`);
      }) &&
      strings.some(
        (s) => s === publisher.workflow || s.endsWith(`/${publisher.workflow}`),
      ) &&
      (publisher.environment === undefined ||
        strings.includes(publisher.environment))
    );
  });
}

export function ensureReady(report: TrustEnsureReport): boolean {
  return report.packages.every((p) =>
    p.publishers.every((r) => r.state === "present" || r.state === "added"),
  );
}

export async function trustEnsure(
  options: TrustEnsureOptions,
  session: Session,
): Promise<TrustEnsureReport> {
  const { npm, log } = session;
  const workspace = findWorkspace(session.cwd);
  const packages = selectPackages(
    workspace.packages,
    options.packages,
    options.all,
    "--all",
  );
  const rootRepository = workspace.rootManifest.repository;
  // A dry run never logs in, opens a browser or prompts. It needs an
  // existing login to read the trust state, and says so if there is none.
  let npmUser: string | null;
  if (options.dryRun) {
    npmUser = npm.whoami() ?? null;
    if (npmUser === null && packages.length > 0)
      throw new Error(
        "--dry-run reads each package's trusted publishers, which needs an npm login, and it never logs in for you. `npm whoami` found none (it also fails when the registry cannot be reached). Run `npm login` first, then re-run.",
      );
  } else {
    npmUser =
      packages.length > 0 ? ensureLoggedIn(session) : (npm.whoami() ?? null);
  }

  function listPublishers(name: string): unknown {
    let listed = npm.trustList(name);
    if (!listed.ok && listed.needsOtp && options.dryRun)
      throw new Error(
        `--dry-run cannot read ${name}'s trusted publishers: npm wants 2FA, and a dry run never prompts. Run without --dry-run to be prompted, or read them yourself with \`npm trust list ${name}\`.`,
      );
    if (!listed.ok && listed.needsOtp) {
      log(`  npm needs 2FA to list ${name}'s trusted publishers.`);
      if (npm.trustListInteractive(name)) listed = npm.trustList(name);
    }
    if (!listed.ok)
      throw new Error(`npm trust list ${name} failed:\n${listed.error}`);
    return listed.configs;
  }

  const results: TrustEnsureReport["packages"][number][] = [];
  for (const pkg of packages) {
    log(`── ${pkg.name}`);
    const onNpm = await isOnNpm(npm, pkg.name);
    const repository =
      options.repository ??
      githubRepo(pkg.manifest.repository) ??
      githubRepo(rootRepository);
    const publishers = options.workflows.map((workflow): PublisherResult => {
      const base = {
        workflow,
        repository: repository ?? null,
        environment: options.environment ?? null,
      };
      if (!onNpm)
        return {
          ...base,
          state: "not-on-npm",
          detail: "Run `npm bootstrap` first.",
        };
      if (repository === undefined)
        return {
          ...base,
          state: "no-repository",
          detail:
            "No GitHub repository in package.json `repository`. Pass --repository owner/name.",
        };
      const publisher: TrustedPublisher = {
        repo: repository,
        workflow,
        environment: options.environment,
      };
      if (hasPublisher(listPublishers(pkg.name), publisher))
        return { ...base, state: "present" };
      if (options.dryRun) return { ...base, state: "would-add" };
      log(`  adding trusted publisher ${repository} → ${workflow}…`);
      if (!npm.trustGithub(pkg.name, publisher))
        return {
          ...base,
          state: "failed",
          detail:
            "npm trust github failed. A 409 Conflict means an existing config overlaps this one; see npm trust list.",
        };
      return hasPublisher(listPublishers(pkg.name), publisher)
        ? { ...base, state: "added" }
        : {
            ...base,
            state: "failed",
            detail: "Added, but npm trust list does not show it yet.",
          };
    });
    results.push({ name: pkg.name, dir: pkg.dir, publishers });
  }
  return {
    root: workspace.root,
    npmUser,
    dryRun: options.dryRun,
    packages: results,
  };
}

export function renderTrustEnsure(report: TrustEnsureReport): string {
  if (report.packages.length === 0)
    return `No public packages in ${report.root}.`;
  return report.packages
    .flatMap((p) =>
      p.publishers.map((r) => {
        const ok = r.state === "present" || r.state === "added";
        const text = {
          present: "already trusted",
          added: "trusted now",
          "would-add": "would add",
          failed: "failed",
          "no-repository": "no repository",
          "not-on-npm": "not on npm",
        }[r.state];
        const where =
          r.repository === null
            ? r.workflow
            : `${r.repository} → ${r.workflow}`;
        return `${ok ? "✓" : "✗"} ${p.name}: ${where}: ${text}${r.detail === undefined ? "" : ` (${r.detail})`}`;
      }),
    )
    .join("\n");
}
