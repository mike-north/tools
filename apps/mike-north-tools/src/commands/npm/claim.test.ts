import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  claim,
  hasPublisher,
  PLACEHOLDER_TAG,
  renderClaim,
  STAGE_STUB_VERSION,
  type ClaimDeps,
  type ClaimOptions,
} from "./claim.ts";
import type { Npm, TrustedPublisher, TrustListResult } from "./npm-cli.ts";
import { findWorkspace, githubRepo } from "./workspace.ts";

function workspace(): string {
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

interface FakeNpm extends Npm {
  readonly calls: string[];
  readonly published: Map<string, string>;
  readonly publishers: Map<string, TrustedPublisher[]>;
}

function fakeNpm(
  options: {
    claimed?: string[];
    /** Polls that see only the staging stub after a publish. */
    lag?: number;
    loggedIn?: boolean;
    publishFails?: number;
    trustFails?: boolean;
    otpOnce?: boolean;
  } = {},
): FakeNpm {
  const calls: string[] = [];
  const published = new Map<string, string>();
  const publishers = new Map<string, TrustedPublisher[]>();
  const versions = new Map<string, string[]>(
    (options.claimed ?? []).map((n) => [n, ["1.0.0"]]),
  );
  let loggedIn = options.loggedIn ?? true;
  let lag = options.lag ?? 0;
  let publishFails = options.publishFails ?? 0;
  let otp = options.otpOnce ?? false;
  return {
    calls,
    published,
    publishers,
    whoami: () => (loggedIn ? "mike" : undefined),
    login() {
      calls.push("login");
      loggedIn = true;
      return true;
    },
    versions(name) {
      if (published.has(name) && lag > 0) {
        lag--;
        return [STAGE_STUB_VERSION];
      }
      return versions.get(name);
    },
    publish(dir, tag) {
      const manifest = JSON.parse(
        readFileSync(join(dir, "package.json"), "utf8"),
      ) as { name: string; version: string };
      calls.push(`publish ${manifest.name}@${manifest.version} ${tag}`);
      published.set(
        manifest.name,
        readFileSync(join(dir, "README.md"), "utf8"),
      );
      versions.set(manifest.name, [STAGE_STUB_VERSION, manifest.version]);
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

const defaults: ClaimOptions = {
  packages: [],
  addTrustedPublisher: false,
  workflow: "release.yml",
  check: false,
  waitMinutes: 10,
};

function deps(
  npm: Npm,
  answers: (string | undefined)[] = [],
  cwd = workspace(),
): ClaimDeps & { readonly questions: string[] } {
  const questions: string[] = [];
  return {
    cwd,
    npm,
    questions,
    ask(question) {
      questions.push(question);
      return answers.shift();
    },
    sleep: () => Promise.resolve(),
    log: () => undefined,
    pollMs: 1,
    pollsPerRound: 3,
  };
}

describe("npm claim", () => {
  it("claims public packages that are not on npm and skips the rest", async () => {
    const npm = fakeNpm({ claimed: ["app"], lag: 2 });
    const report = await claim(defaults, deps(npm));
    expect(npm.calls).toEqual([
      `publish @acme/lib@0.0.0-development.0 ${PLACEHOLDER_TAG}`,
    ]);
    expect(npm.published.get("@acme/lib")).toContain(
      "https://github.com/acme/lib",
    );
    expect(report.packages.map((p) => [p.name, p.claim, p.ready])).toEqual([
      ["app", "claimed", true],
      ["@acme/lib", "newly-claimed", true],
    ]);
  });

  it("logs in when needed", async () => {
    const npm = fakeNpm({ loggedIn: false });
    const report = await claim(defaults, deps(npm));
    expect(npm.calls[0]).toBe("login");
    expect(report.npmUser).toBe("mike");
  });

  it("changes nothing with --check", async () => {
    const npm = fakeNpm({ claimed: ["app"] });
    const report = await claim(
      { ...defaults, check: true, addTrustedPublisher: true },
      deps(npm),
    );
    expect(npm.calls).toEqual([]);
    expect(
      report.packages.map((p) => [p.name, p.claim, p.trustedPublisher?.state]),
    ).toEqual([
      ["app", "claimed", "missing"],
      ["@acme/lib", "unclaimed", "skipped"],
    ]);
    expect(renderClaim(report)).toContain("Run without --check to finish.");
  });

  it("limits to the named packages and rejects unknown ones", async () => {
    const npm = fakeNpm();
    const report = await claim({ ...defaults, packages: ["app"] }, deps(npm));
    expect(report.packages.map((p) => p.name)).toEqual(["app"]);
    await expect(
      claim({ ...defaults, packages: ["internal"] }, deps(npm)),
    ).rejects.toThrow(/Not a public package in this workspace: internal/);
  });

  it("adds a trusted publisher where no matching one exists", async () => {
    const npm = fakeNpm({ claimed: ["app"] });
    npm.publishers.set("app", [
      { repo: "acme/tools", workflow: "release.yml" },
    ]);
    const report = await claim(
      { ...defaults, addTrustedPublisher: true },
      deps(npm),
    );
    expect(npm.calls).toEqual([
      `publish @acme/lib@0.0.0-development.0 ${PLACEHOLDER_TAG}`,
      "trust @acme/lib acme/lib release.yml",
    ]);
    expect(
      report.packages.map((p) => [p.name, p.trustedPublisher?.state, p.ready]),
    ).toEqual([
      ["app", "present", true],
      ["@acme/lib", "added", true],
    ]);
  });

  it("adds a second config when the existing one is for another workflow", async () => {
    const npm = fakeNpm({ claimed: ["app", "@acme/lib"] });
    npm.publishers.set("app", [{ repo: "acme/tools", workflow: "ci.yml" }]);
    await claim(
      {
        ...defaults,
        addTrustedPublisher: true,
        packages: ["app"],
      },
      deps(npm),
    );
    expect(npm.calls).toEqual(["trust app acme/tools release.yml"]);
  });

  it("reports a failed npm trust github", async () => {
    const npm = fakeNpm({ claimed: ["app"], trustFails: true });
    const report = await claim(
      { ...defaults, addTrustedPublisher: true, packages: ["app"] },
      deps(npm),
    );
    expect(report.packages[0]?.trustedPublisher).toMatchObject({
      state: "failed",
      detail: expect.stringContaining("409") as string,
    });
    expect(report.packages[0]?.ready).toBe(false);
  });

  it("runs npm trust list on the terminal when it needs 2FA", async () => {
    const npm = fakeNpm({ claimed: ["app"], otpOnce: true });
    await claim(
      { ...defaults, addTrustedPublisher: true, packages: ["app"] },
      deps(npm),
    );
    expect(npm.calls).toEqual([
      "trust list app (2FA)",
      "trust app acme/tools release.yml",
    ]);
  });

  it("does not count the registry's staging stub as claimed", async () => {
    const npm = fakeNpm({ lag: 4 });
    const d = deps(npm, ["w"]);
    const report = await claim({ ...defaults, packages: ["app"] }, d);
    expect(d.questions).toEqual([
      expect.stringContaining("app is not visible yet"),
    ]);
    expect(report.packages[0]?.claim).toBe("newly-claimed");
  });

  it("stops when asked to while waiting", async () => {
    const npm = fakeNpm({ lag: 100 });
    await expect(
      claim({ ...defaults, packages: ["app"] }, deps(npm, ["q"])),
    ).rejects.toThrow(/Stopped while waiting for app\. Re-run/);
  });

  it("without a terminal, waits up to --wait-minutes", async () => {
    const npm = fakeNpm({ lag: Number.POSITIVE_INFINITY });
    const d = deps(npm);
    await expect(
      claim(
        { ...defaults, packages: ["app"], waitMinutes: 0.000_01 },
        { ...d, sleep: () => new Promise((r) => setTimeout(r, 5)) },
      ),
    ).rejects.toThrow(/still not visible on npm after/);
  });

  it("offers to wait when a publish fails because it already went through", async () => {
    const npm = fakeNpm({ publishFails: 1, lag: 1 });
    const d = deps(npm, ["w"]);
    const report = await claim({ ...defaults, packages: ["app"] }, d);
    expect(d.questions[0]).toContain("Publishing failed");
    expect(npm.calls).toHaveLength(1);
    expect(report.packages[0]?.claim).toBe("newly-claimed");
  });

  it("retries a failed publish when asked to", async () => {
    const npm = fakeNpm({ publishFails: 1 });
    await claim({ ...defaults, packages: ["app"] }, deps(npm, ["r"]));
    expect(npm.calls).toHaveLength(2);
  });
});

describe("findWorkspace", () => {
  it("lists public packages and honors negated globs", () => {
    const root = workspace();
    const found = findWorkspace(join(root, "apps/app"));
    expect(found.root).toBe(root);
    expect(found.packages.map((p) => [p.name, p.dir])).toEqual([
      ["app", "apps/app"],
      ["@acme/lib", "libs/lib"],
    ]);
  });

  it("treats a lone package as a one-package workspace", () => {
    const root = mkdtempSync(join(tmpdir(), "npm-claim-single-"));
    writeFileSync(join(root, "package.json"), '{"name":"solo"}');
    expect(findWorkspace(root).packages.map((p) => p.name)).toEqual(["solo"]);
  });
});

describe("githubRepo", () => {
  it.each([
    ["github:acme/tools", "acme/tools"],
    ["acme/tools", "acme/tools"],
    ["git+https://github.com/acme/tools.git", "acme/tools"],
    ["git@github.com:acme/tools.git", "acme/tools"],
    ["https://gitlab.com/acme/tools", undefined],
  ])("%s → %s", (url, repo) => {
    expect(githubRepo({ url })).toBe(repo);
  });
});

describe("hasPublisher", () => {
  const publisher = { repo: "acme/tools", workflow: "release.yml" };
  it("matches on repository and workflow file, ignoring permissions", () => {
    expect(
      hasPublisher(
        [
          {
            type: "github",
            claims: {
              repository: "Acme/Tools",
              workflow_ref: { file: "release.yml" },
            },
            permissions: ["createStagedPackage"],
          },
        ],
        publisher,
      ),
    ).toBe(true);
    expect(
      hasPublisher(
        [{ claims: { repository: "acme/tools", file: "ci.yml" } }],
        publisher,
      ),
    ).toBe(false);
    expect(hasPublisher([], publisher)).toBe(false);
  });

  it("requires the environment when one is given", () => {
    const configs = [{ repository: "acme/tools", file: "release.yml" }];
    expect(hasPublisher(configs, { ...publisher, environment: "npm" })).toBe(
      false,
    );
  });
});
