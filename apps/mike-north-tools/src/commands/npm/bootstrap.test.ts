import { describe, expect, it } from "vitest";
import {
  bootstrap,
  renderBootstrap,
  type BootstrapOptions,
} from "./bootstrap.ts";
import { fakeNpm, session } from "./test-fakes.ts";

const defaults: BootstrapOptions = {
  packages: [],
  all: true,
  tag: "development",
  dryRun: false,
  waitMinutes: 10,
};

describe("npm bootstrap", () => {
  it("publishes placeholders for packages that are not on npm and skips the rest", async () => {
    const npm = fakeNpm({ claimed: ["app"], lag: 2 });
    const report = await bootstrap(defaults, session(npm));
    expect(npm.calls).toEqual([
      "publish @acme/lib@0.0.0-development.0 development",
    ]);
    expect(npm.published.get("@acme/lib")).toContain(
      "https://github.com/acme/lib",
    );
    expect(report.packages.map((p) => [p.name, p.status])).toEqual([
      ["app", "exists"],
      ["@acme/lib", "created"],
    ]);
  });

  it("needs packages or --all", async () => {
    const npm = fakeNpm();
    await expect(
      bootstrap({ ...defaults, all: false }, session(npm)),
    ).rejects.toThrow(/Name the packages.*--all/);
    expect(npm.calls).toEqual([]);
  });

  it("starts watching a package while the next one is still publishing", async () => {
    const npm = fakeNpm({ publishMs: 40 });
    await bootstrap(defaults, session(npm));
    const firstPublished = npm.events.indexOf("publish-end app");
    const secondPublished = npm.events.indexOf("publish-end @acme/lib");
    expect(firstPublished).toBeGreaterThanOrEqual(0);
    expect(secondPublished).toBeGreaterThan(firstPublished);
    expect(npm.events.slice(firstPublished, secondPublished)).toContain(
      "view app",
    );
  });

  it("stops polling when a later publish fails", async () => {
    // lag keeps the first package invisible, so only cancelling ends the poll.
    const npm = fakeNpm({
      lag: Number.POSITIVE_INFINITY,
      failFrom: "@acme/lib",
    });
    await expect(bootstrap(defaults, session(npm, ["q"]))).rejects.toThrow(
      /Publishing the @acme\/lib placeholder failed/,
    );
    await new Promise((r) => setTimeout(r, 20));
    const views = npm.events.filter((e) => e === "view app").length;
    await new Promise((r) => setTimeout(r, 30));
    expect(npm.events.filter((e) => e === "view app")).toHaveLength(views);
  });

  it("treats a failed registry lookup as not visible yet", async () => {
    const npm = fakeNpm({ viewErrors: 2 });
    const report = await bootstrap(
      { ...defaults, all: false, packages: ["app"] },
      session(npm),
    );
    expect(report.packages[0]?.status).toBe("created");
  });

  it("uses the given dist-tag", async () => {
    const npm = fakeNpm({ claimed: ["app"] });
    await bootstrap({ ...defaults, tag: "next" }, session(npm));
    expect(npm.calls).toEqual(["publish @acme/lib@0.0.0-development.0 next"]);
  });

  it("logs in when needed", async () => {
    const npm = fakeNpm({ loggedIn: false });
    const report = await bootstrap(defaults, session(npm));
    expect(npm.calls[0]).toBe("login");
    expect(report.npmUser).toBe("mike");
  });

  it("does not log in when there is nothing to publish", async () => {
    const npm = fakeNpm({ loggedIn: false, claimed: ["app", "@acme/lib"] });
    await bootstrap(defaults, session(npm));
    expect(npm.calls).toEqual([]);
  });

  it("changes nothing with --dry-run", async () => {
    const npm = fakeNpm({ claimed: ["app"], loggedIn: false });
    const report = await bootstrap({ ...defaults, dryRun: true }, session(npm));
    expect(npm.calls).toEqual([]);
    expect(report.packages.map((p) => p.status)).toEqual([
      "exists",
      "would-create",
    ]);
    expect(renderBootstrap(report)).toContain(
      "✗ @acme/lib: not on npm; would create",
    );
  });

  it("limits to the named packages and rejects unknown ones", async () => {
    const npm = fakeNpm();
    const report = await bootstrap(
      { ...defaults, packages: ["app"], all: false },
      session(npm),
    );
    expect(report.packages.map((p) => p.name)).toEqual(["app"]);
    await expect(
      bootstrap(
        { ...defaults, packages: ["internal"], all: false },
        session(npm),
      ),
    ).rejects.toThrow(/Not a public package in this workspace: internal/);
  });

  it("does not count the registry's staging stub as on npm", async () => {
    const npm = fakeNpm({ lag: 4 });
    const s = session(npm, ["w"]);
    const report = await bootstrap(
      { ...defaults, packages: ["app"], all: false },
      s,
    );
    expect(s.questions).toEqual([
      expect.stringContaining("app not visible yet"),
    ]);
    expect(report.packages[0]?.status).toBe("created");
  });

  it("stops when asked to while waiting", async () => {
    const npm = fakeNpm({ lag: 100 });
    await expect(
      bootstrap(
        { ...defaults, packages: ["app"], all: false },
        session(npm, ["q"]),
      ),
    ).rejects.toThrow(/Stopped while waiting for app\. Re-run/);
  });

  it("without a terminal, waits up to --wait-minutes", async () => {
    const npm = fakeNpm({ lag: Number.POSITIVE_INFINITY });
    const s = session(npm);
    await expect(
      bootstrap(
        {
          ...defaults,
          packages: ["app"],
          all: false,
          waitMinutes: 0.000_01,
        },
        { ...s, sleep: () => new Promise((r) => setTimeout(r, 5)) },
      ),
    ).rejects.toThrow(/still not visible on npm after/);
  });

  it("offers to wait when a publish fails because it already went through", async () => {
    const npm = fakeNpm({ publishFails: 1, lag: 1 });
    const s = session(npm, ["w"]);
    const report = await bootstrap(
      { ...defaults, packages: ["app"], all: false },
      s,
    );
    expect(s.questions[0]).toContain("Publishing failed");
    expect(npm.calls).toHaveLength(1);
    expect(report.packages[0]?.status).toBe("created");
  });

  it("retries a failed publish when asked to", async () => {
    const npm = fakeNpm({ publishFails: 1 });
    await bootstrap(
      { ...defaults, packages: ["app"], all: false },
      session(npm, ["r"]),
    );
    expect(npm.calls).toHaveLength(2);
  });
});
