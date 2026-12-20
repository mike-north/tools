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
  readonly sleep: (ms: number) => Promise<void>;
  readonly log: (line: string) => void;
  readonly pollMs?: number;
  readonly pollsPerRound?: number;
}

/** Whether the registry has a real version, not just the staging stub. */
export function isOnNpm(npm: Npm, name: string): boolean {
  return (npm.versions(name) ?? []).some((v) => v !== STAGE_STUB_VERSION);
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

/**
 * Waits for a just-published package to show up. New packages can take
 * minutes. With a terminal it asks whether to keep waiting; without one it
 * gives up after `waitMinutes`.
 */
export async function waitUntilOnNpm(
  session: Session,
  name: string,
  waitMinutes: number,
): Promise<void> {
  const pollMs = session.pollMs ?? 10_000;
  const polls = session.pollsPerRound ?? 12;
  const started = Date.now();
  for (;;) {
    session.log(`  waiting for ${name} to appear on the registry…`);
    for (let i = 0; i < polls; i++) {
      if (isOnNpm(session.npm, name)) return;
      await session.sleep(pollMs);
    }
    const minutes = (pollMs * polls) / 60_000;
    const choice = session.ask(
      `  ${name} is not visible yet. [w]ait ${String(minutes)} more minutes or [q]uit (re-run later to continue)?`,
      ["w", "q"],
    );
    if (choice === "q")
      throw new Error(
        `Stopped while waiting for ${name}. Re-run to continue; finished steps are skipped.`,
      );
    if (choice === undefined && Date.now() - started >= waitMinutes * 60_000) {
      throw new Error(
        `${name} is still not visible on npm after ${String(waitMinutes)} minutes. Re-run to continue; finished steps are skipped.`,
      );
    }
  }
}
