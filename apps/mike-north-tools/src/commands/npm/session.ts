import type { Npm } from "./npm-cli.ts";
import type { WorkspacePackage } from "../../workspace/workspace.ts";

/**
 * The registry creates this version as soon as a first publish starts,
 * before 2FA completes, so it does not mean the name exists yet.
 */
export const STAGE_STUB_VERSION = "0.0.0-stage";

/** What the npm commands need from their surroundings. Tests swap in fakes. */
export interface Session {
  readonly cwd: string;
  readonly npm: Npm;
  /** Asks on the terminal; undefined when there is no terminal. */
  readonly ask: (
    question: string,
    choices: readonly string[],
  ) => string | undefined;
  /** Resolves after `ms`; rejects early if `signal` aborts. */
  readonly sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  readonly log: (line: string) => void;
  readonly pollMs?: number;
  readonly pollsPerRound?: number;
}

/** Whether the registry has a real version, not just the staging stub. */
export async function isOnNpm(npm: Npm, name: string): Promise<boolean> {
  return ((await npm.versions(name)) ?? []).some(
    (v) => v !== STAGE_STUB_VERSION,
  );
}

/**
 * Picks the packages to act on: the named ones, or every public package
 * when `everything` is set. A bare run is an error, so it never silently
 * means "everything".
 */
export function selectPackages(
  all: readonly WorkspacePackage[],
  names: readonly string[],
  everything: boolean,
  flag: string,
): WorkspacePackage[] {
  if (everything) return [...all];
  if (names.length === 0) {
    throw new Error(
      `Name the packages to act on, or pass ${flag} for every public package in the workspace. Public packages: ${all.map((p) => p.name).join(", ") || "(none)"}.`,
    );
  }
  const unknown = names.filter((n) => !all.some((p) => p.name === n));
  if (unknown.length > 0) {
    const known = all.map((p) => p.name).join(", ") || "(none)";
    throw new Error(
      `Not a public package in this workspace: ${unknown.join(", ")}. Public packages: ${known}.`,
    );
  }
  return all.filter((p) => names.includes(p.name));
}

/** Logs in to npm in the browser when `npm whoami` fails. */
export function ensureLoggedIn(session: Session): string {
  const { npm, log } = session;
  const user = npm.whoami();
  if (user !== undefined) {
    log(`Logged in to npm as ${user}.`);
    return user;
  }
  log("Logging in to npm (a browser window will open)…");
  if (!npm.login()) throw new Error("npm login failed.");
  const after = npm.whoami();
  if (after === undefined)
    throw new Error("Still not logged in after npm login.");
  log(`Logged in to npm as ${after}.`);
  return after;
}

/** Most registry lookups in flight at once. */
const MAX_LOOKUPS = 6;

/** Waits for just-published packages to appear on the registry. */
export interface Waiter {
  /**
   * Starts watching a package that was just published. Polling begins at
   * once and runs while later packages are still being published.
   */
  watch(name: string): void;
  /**
   * Waits until every watched package is visible. New packages can take
   * minutes. With a terminal it asks whether to keep waiting after each
   * round; without one it gives up after `waitMinutes`. Only call it when
   * npm no longer owns the terminal.
   */
  finish(waitMinutes: number): Promise<void>;
  /** Stops background polling. Call on any path that skips `finish`. */
  cancel(): void;
}

/**
 * Packages are published one at a time, because npm needs the terminal for
 * 2FA, but the registry is slow to show a new package. The waiter polls
 * each package from the moment its publish succeeds, in the background of
 * the publishes that follow, so the wait overlaps instead of adding up.
 */
export function createWaiter(session: Session): Waiter {
  const pollMs = session.pollMs ?? 10_000;
  const polls = session.pollsPerRound ?? 12;
  const pending = new Set<string>();
  /** Visible since the last time they were reported. */
  const appeared: string[] = [];
  let lastError: unknown;
  let background: Promise<void> | undefined;
  /** When the latest package was published; the no-terminal wait counts from here. */
  let lastWatch = Date.now();
  const stop = new AbortController();

  /**
   * Looks for every pending package. A failed lookup counts as "not visible
   * yet" and is reported only if the wait runs out. It does not log: while
   * the background poll runs, npm may own the terminal.
   */
  async function check(): Promise<void> {
    const names = [...pending];
    // A few lookups at a time, so a big monorepo does not start dozens of
    // npm processes at once and trip the registry's rate limit.
    for (let i = 0; i < names.length; i += MAX_LOOKUPS) {
      await Promise.all(
        names.slice(i, i + MAX_LOOKUPS).map(async (name) => {
          try {
            if ((await isOnNpm(session.npm, name)) && pending.delete(name))
              appeared.push(name);
            lastError = undefined;
          } catch (error) {
            lastError = error;
          }
        }),
      );
    }
  }

  function report(): void {
    for (const name of appeared.splice(0)) session.log(`  ${name} is on npm`);
  }

  async function poll(): Promise<void> {
    try {
      while (pending.size > 0 && !stop.signal.aborted) {
        // Checking first, then sleeping, so a package that is already
        // visible is noticed at once. Aborting cancels the sleep.
        await check();
        if (pending.size === 0) return;
        try {
          await session.sleep(pollMs, stop.signal);
        } catch {
          return;
        }
      }
    } finally {
      background = undefined;
    }
  }

  function failure(message: string): Error {
    const cause =
      lastError instanceof Error
        ? ` Last registry error: ${lastError.message}`
        : "";
    return new Error(`${message}${cause}`);
  }

  return {
    watch(name) {
      pending.add(name);
      lastWatch = Date.now();
      background ??= poll();
    },
    cancel() {
      stop.abort();
    },
    async finish(waitMinutes) {
      stop.abort();
      // Let an in-flight background lookup settle, so only one runs at a time.
      await background;
      const started = lastWatch;
      for (;;) {
        report();
        if (pending.size > 0)
          session.log(
            `  waiting for ${[...pending].join(", ")} to appear on the registry…`,
          );
        for (let i = 0; i < polls; i++) {
          await check();
          report();
          if (pending.size === 0) return;
          await session.sleep(pollMs);
        }
        const left = [...pending].join(", ");
        const minutes = (pollMs * polls) / 60_000;
        const choice = session.ask(
          `  ${left} not visible yet. [w]ait ${String(minutes)} more minutes or [q]uit (re-run later to continue)?`,
          ["w", "q"],
        );
        if (choice === "q")
          throw failure(
            `Stopped while waiting for ${left}. Re-run to continue; finished steps are skipped.`,
          );
        if (
          choice === undefined &&
          Date.now() - started >= waitMinutes * 60_000
        ) {
          throw failure(
            `${left} still not visible on npm after ${String(waitMinutes)} minutes. Re-run to continue; finished steps are skipped.`,
          );
        }
      }
    },
  };
}
