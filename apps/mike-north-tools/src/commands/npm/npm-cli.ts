import { spawn, spawnSync } from "node:child_process";
import { readSync } from "node:fs";

/** What `npm claim` needs from npm. Tests swap in a fake. */
export interface Npm {
  /** The logged-in user, or undefined when not logged in. */
  whoami(): string | undefined;
  /** `npm login --auth-type=web`, attached to the terminal. */
  login(): boolean;
  /**
   * Published versions, read past npm's cache. Undefined when the registry
   * does not know the package.
   */
  versions(name: string): Promise<readonly string[] | undefined>;
  /**
   * `npm publish` in `dir`, attached to the terminal for 2FA. Asynchronous,
   * so registry polls for earlier packages can run while it does.
   */
  publish(dir: string, tag: string): Promise<boolean>;
  /** Parsed `npm trust list --json`, or an error. */
  trustList(name: string): TrustListResult;
  /** `npm trust list` attached to the terminal, so 2FA can be completed. */
  trustListInteractive(name: string): boolean;
  /** `npm trust github`, attached to the terminal for 2FA. */
  trustGithub(name: string, publisher: TrustedPublisher): boolean;
}

export type TrustListResult =
  | { readonly ok: true; readonly configs: unknown }
  | { readonly ok: false; readonly needsOtp: boolean; readonly error: string };

export interface TrustedPublisher {
  /** `owner/name` on GitHub. */
  readonly repo: string;
  /** Workflow file name under .github/workflows. */
  readonly workflow: string;
  readonly environment?: string | undefined;
}

/** `npm trust` needs npm 11.15 or later. */
const MIN_NPM_VERSION: readonly [number, number] = [11, 15];

/** Longest a quiet npm call (whoami, trust list) may take. */
const QUIET_TIMEOUT_MS = 60_000;
/** Longest an npm call attached to the terminal may take, login and 2FA included. */
const ATTACHED_TIMEOUT_MS = 15 * 60_000;

function timedOut(
  result: { error?: Error | undefined },
  what: string,
  ms: number,
): void {
  if ((result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT")
    throw new Error(
      `\`${what}\` did not finish within ${String(ms / 1000)} seconds, so it was stopped. Check your network and npm login, then re-run.`,
    );
}

function npmPrefix(log: (line: string) => void): readonly string[] {
  const result = spawnSync("npm", ["--version"], {
    encoding: "utf8",
    timeout: QUIET_TIMEOUT_MS,
  });
  if (result.status !== 0) throw new Error("npm is not installed.");
  const version = result.stdout.trim();
  const [major = 0, minor = 0] = version.split(".").map(Number);
  const [minMajor, minMinor] = MIN_NPM_VERSION;
  if (major > minMajor || (major === minMajor && minor >= minMinor))
    return ["npm"];
  log(
    `npm ${version} is older than ${MIN_NPM_VERSION.join(".")}; using npx npm@latest.`,
  );
  return ["npx", "--yes", "npm@latest"];
}

/** Runs a command with no stdin and captures its output, without blocking. */
function runQuiet(
  cmd: string,
  args: readonly string[],
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      child.kill();
      resolve({
        status: null,
        stdout,
        stderr: `\`${cmd} ${args.join(" ")}\` did not finish within ${String(QUIET_TIMEOUT_MS / 1000)} seconds, so it was stopped. Check your network.`,
      });
    }, QUIET_TIMEOUT_MS);
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      resolve({ status: null, stdout, stderr: error.message });
    });
    child.on("close", (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });
}

/**
 * The real npm. Nothing reads stdin while npm runs, so npm's own prompts
 * (browser login, "Press ENTER", 2FA) get every keystroke. `publish` and
 * `versions` are asynchronous so the registry can be polled while a publish
 * owns the terminal; polls spawn `npm view` with no stdin, so they cannot
 * take keystrokes. npm's stdout goes to stderr, so the command's stdout
 * stays its result alone.
 */
export function npmCli(log: (line: string) => void): Npm {
  const [cmd = "npm", ...pre] = npmPrefix(log);

  function attached(args: readonly string[], cwd?: string): boolean {
    const result = spawnSync(cmd, [...pre, ...args], {
      stdio: ["inherit", process.stderr, "inherit"],
      cwd,
      timeout: ATTACHED_TIMEOUT_MS,
    });
    timedOut(result, `npm ${args.join(" ")}`, ATTACHED_TIMEOUT_MS);
    return result.status === 0;
  }

  function quiet(args: readonly string[]) {
    const result = spawnSync(cmd, [...pre, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: QUIET_TIMEOUT_MS,
    });
    timedOut(result, `npm ${args.join(" ")}`, QUIET_TIMEOUT_MS);
    return result;
  }

  return {
    whoami() {
      const result = quiet(["whoami"]);
      return result.status === 0 ? result.stdout.trim() : undefined;
    },
    login: () => attached(["login", "--auth-type=web"]),
    async versions(name) {
      // Plain npm is enough for `view` on any npm version. Going through
      // `npx` here could race the `npx` publish for the same cache.
      const result = await runQuiet("npm", [
        "view",
        name,
        "versions",
        "--json",
        "--prefer-online",
      ]);
      if (result.status !== 0) {
        // Only "no such package" means the name is free. Anything else
        // (network, auth, rate limit) must not look like a missing package.
        if (/E404|404 Not Found/.test(result.stderr)) return undefined;
        throw new Error(
          `npm view ${name} failed: ${result.stderr.trim() || `exit ${String(result.status)}`}`,
        );
      }
      const parsed: unknown = JSON.parse(result.stdout || "[]");
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list.filter((v): v is string => typeof v === "string");
    },
    publish: (dir, tag) =>
      new Promise((resolve) => {
        const child = spawn(
          cmd,
          [...pre, "publish", "--access", "public", "--tag", tag],
          { stdio: ["inherit", process.stderr, "inherit"], cwd: dir },
        );
        child.on("error", () => {
          resolve(false);
        });
        child.on("close", (code) => {
          resolve(code === 0);
        });
      }),
    trustList(name) {
      const result = quiet(["trust", "list", name, "--json"]);
      if (result.status === 0) {
        const text = result.stdout.trim();
        return { ok: true, configs: text === "" ? [] : JSON.parse(text) };
      }
      const error = `${result.stdout}\n${result.stderr}`.trim();
      return {
        ok: false,
        needsOtp: /EOTP|one-time password/i.test(error),
        error,
      };
    },
    trustListInteractive: (name) => attached(["trust", "list", name]),
    trustGithub: (name, publisher) =>
      attached([
        "trust",
        "github",
        name,
        "--file",
        publisher.workflow,
        "--repo",
        publisher.repo,
        ...(publisher.environment === undefined
          ? []
          : ["--env", publisher.environment]),
        "--allow-publish",
        "--yes",
      ]),
  };
}

/**
 * Asks a question on the terminal and returns the first letter of a valid
 * answer, or undefined when there is no terminal to ask on. Reads stdin
 * only while asking, so no reader is left open while npm runs.
 */
export function terminalAsk(
  question: string,
  choices: readonly string[],
): string | undefined {
  if (!process.stdin.isTTY || !process.stderr.isTTY) return undefined;
  for (;;) {
    process.stderr.write(`${question} `);
    const line = readLine();
    if (line === undefined) return undefined;
    const answer = line.trim().toLowerCase();
    if (choices.includes(answer)) return answer;
  }
}

function readLine(): string | undefined {
  const buffer = Buffer.alloc(256);
  for (;;) {
    try {
      const n = readSync(0, buffer, 0, buffer.length, null);
      return n === 0 ? undefined : buffer.toString("utf8", 0, n);
    } catch (error) {
      // A non-blocking stdin has nothing yet: wait a moment and read again.
      if ((error as NodeJS.ErrnoException).code !== "EAGAIN") return undefined;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
}
