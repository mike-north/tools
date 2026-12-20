import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { STAGE_STUB_VERSION, type Session } from "./session.ts";
import type { Npm, TrustedPublisher, TrustListResult } from "./npm-cli.ts";

export function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), "npm-claim-test-"));
  const write = (dir: string, manifest: object) => {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), JSON.stringify(manifest));
  };
  writeFileSync(
    join(root, "pnpm-workspace.yaml"),
    "packages:\n  - apps/*\n  - libs/*\n  - '!libs/ignored'\n",
  );
  write(".", {
    name: "root",
    private: true,
    repository: "github:acme/tools",
  });
  write("apps/app", { name: "app", description: "The app" });
  write("libs/lib", {
    name: "@acme/lib",
    repository: {
      type: "git",
      url: "git+https://github.com/acme/lib.git",
    },
  });
  write("libs/internal", { name: "internal", private: true });
  write("libs/ignored", { name: "ignored" });
  return root;
}

export interface FakeNpm extends Npm {
  readonly calls: string[];
  /** publish-start/publish-end/view events, in order. */
  readonly events: string[];
  readonly published: Map<string, string>;
  readonly publishers: Map<string, TrustedPublisher[]>;
}

export function fakeNpm(
  options: {
    claimed?: string[];
    /** Polls, per package, that see only the staging stub after a publish. */
    lag?: number;
    loggedIn?: boolean;
    publishFails?: number;
    trustFails?: boolean;
    otpOnce?: boolean;
    /** Milliseconds each publish takes, so polls can run meanwhile. */
    publishMs?: number;
    /** The package whose publish fails and every one after it. */
    failFrom?: string;
    /** Registry lookups that throw before they work. */
    viewErrors?: number;
  } = {},
): FakeNpm {
  const calls: string[] = [];
  const events: string[] = [];
  const published = new Map<string, string>();
  const publishers = new Map<string, TrustedPublisher[]>();
  const versions = new Map<string, string[]>(
    (options.claimed ?? []).map((n) => [n, ["1.0.0"]]),
  );
  let loggedIn = options.loggedIn ?? true;
  /** Stub-only answers left, per package. */
  const lag = new Map<string, number>();
  let publishFails = options.publishFails ?? 0;
  let viewErrors = options.viewErrors ?? 0;
  let otp = options.otpOnce ?? false;
  function visibleVersions(name: string): string[] | undefined {
    if (published.has(name)) {
      const left = lag.get(name) ?? options.lag ?? 0;
      if (left > 0) {
        lag.set(name, left - 1);
        return [STAGE_STUB_VERSION];
      }
    }
    return versions.get(name);
  }
  return {
    calls,
    events,
    published,
    publishers,
    whoami: () => (loggedIn ? "mike" : undefined),
    login() {
      calls.push("login");
      loggedIn = true;
      return true;
    },
    versions(name) {
      events.push(`view ${name}`);
      if (viewErrors > 0 && published.size > 0) {
        viewErrors--;
        return Promise.reject(new Error("registry returned garbage"));
      }
      // Real npm answers asynchronously.
      return new Promise((resolve) => {
        setImmediate(() => {
          resolve(visibleVersions(name));
        });
      });
    },
    async publish(dir, tag) {
      const manifest = JSON.parse(
        readFileSync(join(dir, "package.json"), "utf8"),
      ) as { name: string; version: string };
      calls.push(`publish ${manifest.name}@${manifest.version} ${tag}`);
      events.push(`publish-start ${manifest.name}`);
      published.set(
        manifest.name,
        readFileSync(join(dir, "README.md"), "utf8"),
      );
      versions.set(manifest.name, [STAGE_STUB_VERSION, manifest.version]);
      if (options.publishMs !== undefined)
        await new Promise((r) => setTimeout(r, options.publishMs));
      events.push(`publish-end ${manifest.name}`);
      if (options.failFrom === manifest.name) return false;
      if (publishFails > 0) {
        publishFails--;
        return false;
      }
      return true;
    },
    trustList(name): TrustListResult {
      if (otp) {
        return { ok: false, needsOtp: true, error: "npm error code EOTP" };
      }
      return {
        ok: true,
        configs: (publishers.get(name) ?? []).map((p) => ({
          type: "github",
          claims: { repository: p.repo, workflow_ref: { file: p.workflow } },
          permissions: ["createStagedPackage", "publish"],
        })),
      };
    },
    trustListInteractive(name) {
      calls.push(`trust list ${name} (2FA)`);
      otp = false;
      return true;
    },
    trustGithub(name, publisher) {
      calls.push(`trust ${name} ${publisher.repo} ${publisher.workflow}`);
      if (options.trustFails === true) return false;
      publishers.set(name, [...(publishers.get(name) ?? []), publisher]);
      return true;
    },
  };
}

export function session(
  npm: Npm,
  answers: (string | undefined)[] = [],
  cwd: string = workspace(),
): Session & { readonly questions: string[] } {
  const questions: string[] = [];
  return {
    cwd,
    npm,
    questions,
    ask(question: string) {
      questions.push(question);
      return answers.shift();
    },
    sleep: () => new Promise((resolve) => setTimeout(resolve, 1)),
    log: () => undefined,
    pollMs: 1,
    pollsPerRound: 3,
  };
}
