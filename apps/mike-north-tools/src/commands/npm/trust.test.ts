import { describe, expect, it } from "vitest";
import { fakeNpm, session } from "./test-fakes.ts";
import {
  ensureReady,
  hasPublisher,
  renderTrustEnsure,
  trustEnsure,
  type TrustEnsureOptions,
} from "./trust.ts";

const defaults: TrustEnsureOptions = {
  packages: [],
  all: true,
  workflows: ["release.yml"],
  dryRun: false,
};

describe("npm trust ensure", () => {
  it("adds a trusted publisher where no matching one exists", async () => {
    const npm = fakeNpm({ claimed: ["app", "@acme/lib"] });
    npm.publishers.set("app", [
      { repo: "acme/tools", workflow: "release.yml" },
    ]);
    const report = await trustEnsure(defaults, session(npm));
    expect(npm.calls).toEqual(["trust @acme/lib acme/lib release.yml"]);
    expect(
      report.packages.map((p) => [p.name, p.publishers.map((r) => r.state)]),
    ).toEqual([
      ["app", ["present"]],
      ["@acme/lib", ["added"]],
    ]);
    expect(ensureReady(report)).toBe(true);
  });

  it("needs packages or --all", async () => {
    const npm = fakeNpm({ claimed: ["app"] });
    await expect(
      trustEnsure({ ...defaults, all: false }, session(npm)),
    ).rejects.toThrow(/Name the packages.*--all/);
  });

  it("adds a second config beside one for another workflow", async () => {
    const npm = fakeNpm({ claimed: ["app"] });
    npm.publishers.set("app", [{ repo: "acme/tools", workflow: "ci.yml" }]);
    await trustEnsure(
      { ...defaults, packages: ["app"], all: false },
      session(npm),
    );
    expect(npm.calls).toEqual(["trust app acme/tools release.yml"]);
    expect(npm.publishers.get("app")).toHaveLength(2);
  });

  it("ensures each workflow, and the repository can be overridden", async () => {
    const npm = fakeNpm({ claimed: ["app"] });
    const report = await trustEnsure(
      {
        ...defaults,
        packages: ["app"],
        all: false,
        repository: "other/repo",
        workflows: ["release.yml", "canary.yml"],
      },
      session(npm),
    );
    expect(npm.calls).toEqual([
      "trust app other/repo release.yml",
      "trust app other/repo canary.yml",
    ]);
    expect(report.packages[0]?.publishers.map((r) => r.state)).toEqual([
      "added",
      "added",
    ]);
  });

  it("changes nothing with --dry-run", async () => {
    const npm = fakeNpm({ claimed: ["app"] });
    const report = await trustEnsure(
      { ...defaults, packages: ["app"], all: false, dryRun: true },
      session(npm),
    );
    expect(npm.calls).toEqual([]);
    expect(report.packages[0]?.publishers[0]?.state).toBe("would-add");
    expect(ensureReady(report)).toBe(false);
    expect(renderTrustEnsure(report)).toContain(
      "✗ app: acme/tools → release.yml: would add",
    );
  });

  it("never logs in during --dry-run, and says what is missing", async () => {
    const npm = fakeNpm({ claimed: ["app"], loggedIn: false });
    await expect(
      trustEnsure(
        { ...defaults, packages: ["app"], all: false, dryRun: true },
        session(npm),
      ),
    ).rejects.toThrow(/never logs in.*npm login/);
    expect(npm.calls).toEqual([]);
  });

  it("never prompts for 2FA during --dry-run", async () => {
    const npm = fakeNpm({ claimed: ["app"], otpOnce: true });
    await expect(
      trustEnsure(
        { ...defaults, packages: ["app"], all: false, dryRun: true },
        session(npm),
      ),
    ).rejects.toThrow(/never prompts/);
    expect(npm.calls).toEqual([]);
  });

  it("reports packages that are not on npm yet", async () => {
    const npm = fakeNpm({ claimed: ["app"] });
    const report = await trustEnsure(defaults, session(npm));
    expect(report.packages.map((p) => p.publishers[0]?.state)).toEqual([
      "added",
      "not-on-npm",
    ]);
    expect(npm.calls).toEqual(["trust app acme/tools release.yml"]);
  });

  it("reports a failed npm trust github", async () => {
    const npm = fakeNpm({ claimed: ["app"], trustFails: true });
    const report = await trustEnsure(
      { ...defaults, packages: ["app"], all: false },
      session(npm),
    );
    expect(report.packages[0]?.publishers[0]).toMatchObject({
      state: "failed",
      detail: expect.stringContaining("409") as string,
    });
    expect(ensureReady(report)).toBe(false);
  });

  it("runs npm trust list on the terminal when it needs 2FA", async () => {
    const npm = fakeNpm({ claimed: ["app"], otpOnce: true });
    await trustEnsure(
      { ...defaults, packages: ["app"], all: false },
      session(npm),
    );
    expect(npm.calls).toEqual([
      "trust list app (2FA)",
      "trust app acme/tools release.yml",
    ]);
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
