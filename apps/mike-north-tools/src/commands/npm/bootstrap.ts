import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ensureLoggedIn,
  isOnNpm,
  selectPackages,
  createWaiter,
  type Session,
} from "./session.ts";
import {
  findWorkspace,
  githubRepo,
  type WorkspacePackage,
} from "../../workspace/workspace.ts";

/** The version a bootstrap publishes. Real releases sort above it. */
export const PLACEHOLDER_VERSION = "0.0.0-development.0";

export interface BootstrapOptions {
  readonly packages: readonly string[];
  /** Every public workspace package; those already on npm are skipped. */
  readonly all: boolean;
  /** Dist-tag for the placeholder, so `latest` is left alone. */
  readonly tag: string;
  readonly dryRun: boolean;
  /** Without a terminal, how long to wait for a new package to appear. */
  readonly waitMinutes: number;
}

/**
 * - `exists`: already on npm; skipped.
 * - `created`: this run published the placeholder.
 * - `would-create`: not on npm; `--dry-run` published nothing.
 */
type BootstrapStatus = "exists" | "created" | "would-create";

export interface BootstrapReport {
  readonly root: string;
  readonly npmUser: string | null;
  readonly dryRun: boolean;
  readonly packages: readonly {
    readonly name: string;
    readonly dir: string;
    readonly status: BootstrapStatus;
  }[];
}

export async function bootstrap(
  options: BootstrapOptions,
  session: Session,
): Promise<BootstrapReport> {
  const { npm, log, ask } = session;
  const workspace = findWorkspace(session.cwd);
  const packages = selectPackages(
    workspace.packages,
    options.packages,
    options.all,
    "--all",
  );
  const rootRepository = workspace.rootManifest.repository;

  const status = new Map<string, BootstrapStatus>();
  for (const pkg of packages) {
    status.set(
      pkg.name,
      (await isOnNpm(npm, pkg.name)) ? "exists" : "would-create",
    );
  }
  const pending = packages.filter((p) => status.get(p.name) !== "exists");
  const npmUser =
    !options.dryRun && pending.length > 0
      ? ensureLoggedIn(session)
      : (npm.whoami() ?? null);

  /**
   * Publishes one placeholder. Returns once npm accepted it, or once the
   * user says it already went through, so the caller can start watching the
   * registry for it.
   */
  async function publishPlaceholder(pkg: WorkspacePackage): Promise<void> {
    for (;;) {
      log(
        `  publishing placeholder ${PLACEHOLDER_VERSION} (tag ${options.tag})…`,
      );
      const dir = mkdtempSync(join(tmpdir(), "npm-bootstrap-"));
      let published: boolean;
      try {
        const repository = pkg.manifest.repository ?? rootRepository;
        const repo = githubRepo(repository);
        writeFileSync(
          join(dir, "package.json"),
          `${JSON.stringify(
            {
              name: pkg.name,
              version: PLACEHOLDER_VERSION,
              description:
                `Placeholder so the name exists on npm. ${pkg.manifest.description ?? ""}`.trim(),
              license: pkg.manifest.license,
              repository,
            },
            null,
            2,
          )}\n`,
        );
        writeFileSync(
          join(dir, "README.md"),
          `# ${pkg.name}\n\nPlaceholder so the name exists on npm.${repo === undefined ? "" : ` Real releases come from https://github.com/${repo}.`}\n`,
        );
        published = await npm.publish(dir, options.tag);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
      if (published) return;
      // A publish that went through but is not visible yet fails again
      // here (the version exists), so offer to wait instead of giving up.
      const choice = ask(
        "  Publishing failed. If it was already published, [w]ait for it to appear; or [r]etry, or [q]uit?",
        ["w", "r", "q"],
      );
      if (choice === "w") return;
      if (choice === "r") continue;
      if (choice === undefined && (await isOnNpm(npm, pkg.name))) return;
      throw new Error(`Publishing the ${pkg.name} placeholder failed.`);
    }
  }

  // Publishing needs the terminal for 2FA, so it goes one package at a
  // time. The registry is slow to show a new package, so each one is
  // watched from the moment it is published, while the next is published.
  const waiter = createWaiter(session);
  const published: string[] = [];
  try {
    for (const pkg of packages) {
      log(`── ${pkg.name}`);
      if (status.get(pkg.name) === "exists") {
        log("  on npm: already");
      } else if (options.dryRun) {
        log("  on npm: no (--dry-run: nothing published)");
      } else {
        await publishPlaceholder(pkg);
        waiter.watch(pkg.name);
        published.push(pkg.name);
      }
    }
  } catch (error) {
    // Stop polling, or the process would keep running after the error.
    waiter.cancel();
    if (published.length > 0)
      log(
        `Published before stopping: ${published.join(", ")}. Re-run to continue; finished steps are skipped.`,
      );
    throw error;
  }
  if (published.length > 0) {
    await waiter.finish(options.waitMinutes);
    for (const name of published) status.set(name, "created");
  }
  return {
    root: workspace.root,
    npmUser,
    dryRun: options.dryRun,
    packages: packages.map((p) => ({
      name: p.name,
      dir: p.dir,
      status: status.get(p.name) ?? "exists",
    })),
  };
}

export function renderBootstrap(report: BootstrapReport): string {
  if (report.packages.length === 0)
    return `No public packages in ${report.root}.`;
  const lines = report.packages.map((p) => {
    const text = {
      exists: "already on npm",
      created: `created (${PLACEHOLDER_VERSION})`,
      "would-create": "not on npm; would create",
    }[p.status];
    return `${p.status === "would-create" ? "✗" : "✓"} ${p.name}: ${text}`;
  });
  return lines.join("\n");
}
