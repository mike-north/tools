import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createCli, type Cli, type RunContext } from "./create-cli.ts";
import { defineCommand, defineCommandGroup } from "./define-command.ts";

const greet = defineCommand({
  name: "greet",
  summary: "Greet people",
  useWhen: "Use when someone needs a greeting.",
  description: "Prints a greeting for each name.",
  input: z.object({
    names: z.array(z.string()).min(1).describe("People to greet"),
    times: z
      .number()
      .int()
      .positive()
      .default(1)
      .describe("How many times to greet each person"),
    shout: z.boolean().optional().describe("Upper-case the greeting"),
  }),
  positionals: ["names"],
  examples: [
    { args: ["Ada"], description: "Greets Ada once." },
    {
      args: ["Ada", "Grace", "--times", "2", "--shout"],
      description: "Shouts at Ada and Grace twice.",
    },
  ],
  agentNotes: ["Pass every name in one call."],
  run({ names, times, shout }) {
    const greetings = names.flatMap((n) =>
      Array.from({ length: times }, () => `Hello, ${n}`),
    );
    return {
      greetings:
        shout === true ? greetings.map((g) => g.toUpperCase()) : greetings,
    };
  },
  render: ({ greetings }) => greetings.join("\n"),
});

const cli = createCli({
  name: "t",
  version: "1.2.3",
  description: "Test CLI",
  useWhen: "Use when testing.",
  commands: [greet],
});

async function run(argv: string[], isAgent = false) {
  const out: string[] = [];
  const err: string[] = [];
  const context: RunContext = {
    cwd: "/",
    env: {},
    isAgent,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
  };
  const code = await cli.run(argv, context);
  return { code, out: out.join(""), err: err.join("") };
}

function pageOf(cli: Cli, path: string): string {
  const command = cli.commands.find((c) => c.path.join(" ") === path);
  if (!command) throw new Error(`no command ${path}`);
  return cli.referencePage(command);
}

describe("createCli", () => {
  it("prints the version", async () => {
    expect(await run(["--version"])).toMatchObject({ code: 0, out: "1.2.3\n" });
  });

  it("leads top-level help with when to use the CLI and each command", async () => {
    const { out } = await run(["--help"]);
    expect(out).toContain("Use when testing.");
    expect(out).toMatch(
      /greet .*Greet people\. Use when someone needs a greeting\./s,
    );
  });

  it("prints help with no args", async () => {
    const { code, out } = await run([]);
    expect(code).toBe(0);
    expect(out).toContain("greet");
    expect(out).toContain("Greet people");
  });

  it("shows examples in subcommand help", async () => {
    const { code, out } = await run(["greet", "--help"]);
    expect(code).toBe(0);
    expect(out).toContain("$ t greet Ada Grace --times 2 --shout");
    expect(out).toContain("Shouts at Ada and Grace twice.");
  });

  it("renders human output by default", async () => {
    expect(await run(["greet", "Ada", "--times", "2"])).toMatchObject({
      code: 0,
      out: "Hello, Ada\nHello, Ada\n",
    });
  });

  it("renders JSON", async () => {
    const { out } = await run(["greet", "Ada", "--format", "json"]);
    expect(JSON.parse(out)).toEqual({ greetings: ["Hello, Ada"] });
  });

  it("defaults to TOON for agents", async () => {
    const { out } = await run(["greet", "Ada", "Grace"], true);
    expect(out).toBe('greetings[2]: "Hello, Ada","Hello, Grace"\n');
  });

  it("validates input with the schema", async () => {
    const { code, err } = await run(["greet", "Ada", "--times", "0"]);
    expect(code).toBe(2);
    expect(err).toContain("times:");
  });

  it("enforces required positionals through the schema", async () => {
    const { code, err } = await run(["greet"]);
    expect(code).toBe(2);
    expect(err).toContain("names:");
  });

  it("prints a skill for a command without needing its arguments", async () => {
    const { code, out } = await run(["greet", "--skill"]);
    expect(code).toBe(0);
    expect(out).toMatch(
      /^---\nname: t-greet\ndescription: Greet people. Use when someone needs a greeting.\n---/,
    );
    expect(out).toContain("- Pass every name in one call.");
  });

  it("prints a skill for the whole CLI", async () => {
    const { code, out } = await run(["--skill"]);
    expect(code).toBe(0);
    expect(out).toContain(
      "- `t greet`: Greet people. Use when someone needs a greeting.",
    );
  });

  it("fails on an unknown command", async () => {
    const { code, err } = await run(["nope"]);
    expect(code).toBe(2);
    expect(err).toContain("unknown command 'nope'");
  });

  it("checks that examples parse and validate", () => {
    expect(cli.checkExamples()).toEqual([]);
    const bad = defineCommand({
      ...greet.definition,
      name: "bad",
      examples: [
        { args: [], description: "Missing names." },
        { args: ["Ada", "--nope"], description: "Unknown option." },
      ],
    });
    const problems = createCli({
      name: "t",
      version: "0",
      description: "x",
      useWhen: "Use when testing.",
      commands: [bad],
    }).checkExamples();
    expect(problems).toHaveLength(2);
  });
});

describe("defineCommand", () => {
  const base = greet.definition;

  it("requires a description on every field", () => {
    expect(() =>
      defineCommand({
        ...base,
        input: z.object({ names: z.array(z.string()) }),
        positionals: ["names"],
      }),
    ).toThrow("field 'names': add a description");
  });

  it("requires two examples at runtime too", () => {
    const examples = [base.examples[0]] as unknown as typeof base.examples;
    expect(() => defineCommand({ ...base, examples })).toThrow(
      "at least two examples",
    );
  });

  it("requires useWhen to start with 'Use when'", () => {
    expect(() =>
      defineCommand({ ...base, useWhen: "Handy for greetings." }),
    ).toThrow('useWhen must start with "Use when"');
  });

  it("rejects reserved field names", () => {
    expect(() =>
      defineCommand({
        ...base,
        input: z.object({ format: z.string().describe("x") }),
        positionals: [],
      }),
    ).toThrow("'format' is reserved");
  });

  it("rejects duplicate command names", () => {
    expect(() =>
      createCli({
        name: "t",
        version: "0",
        description: "x",
        useWhen: "Use when testing.",
        commands: [greet, greet],
      }),
    ).toThrow("Duplicate command: greet");
  });
});

describe("inputTypes", () => {
  it("renders an interface per command with TSDoc from the schema", () => {
    const out = cli.inputTypes();
    expect(out).toContain("export interface GreetInput {");
    expect(out).toContain("  readonly names: readonly string[];");
    expect(out).toContain("  readonly times?: number;");
    expect(out).toContain("   * How many times to greet each person");
    expect(out).toContain("   * @defaultValue `1`");
    expect(out).toContain(" * t greet Ada Grace --times 2 --shout");
    expect(out).toContain(" * @public");
  });
});

describe("custom formats and errors", () => {
  const check = defineCommand({
    name: "check",
    summary: "Check something",
    useWhen: "Use when something needs checking.",
    description: "Checks something and reports problems.",
    input: z.object({
      fail: z.boolean().default(false).describe("Throw instead of checking"),
    }),
    examples: [
      { args: [], description: "Checks." },
      { args: ["--format", "ci"], description: "Checks, for CI." },
    ],
    errorExitCode: 2,
    formats: {
      ci: {
        description: "One line per problem, for CI logs.",
        render: (data: { problems: string[] }) =>
          data.problems.map((p) => `!! ${p}`).join("\n"),
        renderError: (message) => `!! error: ${message}`,
        isDefault: (env) => env["CI"] === "true",
      },
    },
    run({ fail }, { log }) {
      if (fail) throw new Error("boom");
      log("checking");
      return { problems: ["a"] };
    },
    render: (data) => data.problems.join("\n"),
    exitCode: (data) => (data.problems.length > 0 ? 1 : 0),
  });
  const ciCli = createCli({
    name: "t",
    version: "1.0.0",
    description: "Test CLI",
    useWhen: "Use when testing.",
    commands: [check],
  });

  async function runCi(argv: string[], env: Record<string, string> = {}) {
    const out: string[] = [];
    const err: string[] = [];
    const code = await ciCli.run(argv, {
      cwd: "/",
      env,
      isAgent: true,
      stdout: (t) => out.push(t),
      stderr: (t) => err.push(t),
    });
    return { code, out: out.join(""), err: err.join("") };
  }

  it("renders a custom format and logs to stderr", async () => {
    expect(await runCi(["check", "--format", "ci"])).toEqual({
      code: 1,
      out: "!! a\n",
      err: "checking\n",
    });
  });

  it("lets a custom format claim the default over TOON", async () => {
    expect((await runCi(["check"], { CI: "true" })).out).toBe("!! a\n");
    expect((await runCi(["check"])).out).toContain("problems[1]: a");
  });

  it("uses the command's error exit code and error renderer", async () => {
    expect(await runCi(["check", "--fail", "--format", "ci"])).toMatchObject({
      code: 2,
      err: "!! error: boom\n",
    });
  });

  it("documents custom formats", () => {
    expect(pageOf(ciCli, "check")).toContain(
      "- `--format ci`: One line per problem, for CI logs.",
    );
  });

  it("rejects a custom format that shadows a built-in one", () => {
    expect(() =>
      defineCommand({
        ...check.definition,
        formats: {
          json: { description: "x", render: () => "" },
        },
      }),
    ).toThrow("not a built-in format");
  });
});

describe("command groups", () => {
  const leaf = (name: string) =>
    defineCommand({
      name,
      summary: `Run ${name}`,
      useWhen: `Use when you need to run ${name}.`,
      description: `Runs ${name}.`,
      input: z.object({
        loud: z.boolean().default(false).describe("Shout the result"),
      }),
      examples: [
        { args: [], description: `Runs ${name}.` },
        { args: ["--loud"], description: `Runs ${name} loudly.` },
      ],
      run: ({ loud }) => ({ ran: loud ? name.toUpperCase() : name }),
      render: ({ ran }) => ran,
    });
  const grouped = createCli({
    name: "t",
    version: "1.0.0",
    description: "Test CLI",
    useWhen: "Use when testing.",
    commands: [
      greet,
      defineCommandGroup({
        name: "pkg",
        summary: "Package commands",
        description: "Commands for packages.",
        commands: [leaf("claim"), leaf("list")],
      }),
    ],
  });

  async function runGrouped(argv: string[]) {
    const out: string[] = [];
    const err: string[] = [];
    const code = await grouped.run(argv, {
      cwd: "/",
      env: {},
      isAgent: false,
      stdout: (t) => out.push(t),
      stderr: (t) => err.push(t),
    });
    return { code, out: out.join(""), err: err.join("") };
  }

  it("runs a subcommand by its full path", async () => {
    expect(await runGrouped(["pkg", "claim", "--loud"])).toMatchObject({
      code: 0,
      out: "CLAIM\n",
    });
  });

  it("lists a group's commands when only the group is given", async () => {
    const { code, out } = await runGrouped(["pkg"]);
    expect(code).toBe(0);
    expect(out).toContain("claim");
    expect(out).toContain("Run list");
  });

  it("shows the full path in examples and docs", async () => {
    const { out } = await runGrouped(["pkg", "claim", "--help"]);
    expect(out).toContain("$ t pkg claim --loud");
    expect(pageOf(grouped, "pkg claim")).toContain("# `t pkg claim`");
    expect(grouped.referenceTable((c) => `${c.path.join("/")}.md`)).toContain(
      "[`t pkg claim`](pkg/claim.md)",
    );
    expect(grouped.inputTypes()).toContain("export interface PkgClaimInput");
    expect(grouped.checkExamples()).toEqual([]);
  });

  it("prints skills for the group, its commands and the CLI", async () => {
    expect((await runGrouped(["pkg", "--skill"])).out).toContain(
      "- `t pkg claim`: Run claim",
    );
    expect((await runGrouped(["pkg", "list", "--skill"])).out).toContain(
      "name: t-pkg-list",
    );
    expect((await runGrouped(["--skill"])).out).toContain("- `t pkg list`");
  });

  it("fails on an unknown subcommand", async () => {
    expect((await runGrouped(["pkg", "nope"])).code).toBe(2);
  });

  it("rejects a group whose name clashes with a command", () => {
    expect(() =>
      createCli({
        name: "t",
        version: "1.0.0",
        description: "Test CLI",
        useWhen: "Use when testing.",
        commands: [
          leaf("pkg"),
          defineCommandGroup({
            name: "pkg",
            summary: "Package commands",
            description: "Commands for packages.",
            commands: [leaf("claim")],
          }),
        ],
      }),
    ).toThrow(/Duplicate command: pkg/);
  });

  it("nests groups", async () => {
    const nested = createCli({
      name: "t",
      version: "1.0.0",
      description: "Test CLI",
      useWhen: "Use when testing.",
      commands: [
        defineCommandGroup({
          name: "outer",
          summary: "Outer",
          description: "Outer group.",
          commands: [
            leaf("top"),
            defineCommandGroup({
              name: "inner",
              summary: "Inner",
              description: "Inner group.",
              commands: [leaf("deep")],
            }),
          ],
        }),
      ],
    });
    const out: string[] = [];
    const context = (): RunContext => ({
      cwd: "/",
      env: {},
      isAgent: false,
      stdout: (t) => out.push(t),
      stderr: (t) => out.push(t),
    });
    expect(
      await nested.run(["outer", "inner", "deep", "--loud"], context()),
    ).toBe(0);
    expect(out.join("")).toBe("DEEP\n");
    out.length = 0;
    await nested.run(["outer", "inner"], context());
    expect(out.join("")).toContain("deep");
    out.length = 0;
    await nested.run(["outer", "inner", "--skill"], context());
    expect(out.join("")).toContain("- `t outer inner deep`: Run deep");
    expect(nested.referenceTable((c) => `${c.path.join("/")}.md`)).toContain(
      "[`t outer inner deep`](outer/inner/deep.md)",
    );
    expect(nested.inputTypes()).toContain("OuterInnerDeepInput");
    expect(nested.checkExamples()).toEqual([]);
  });
});

describe("completion", () => {
  const nested = createCli({
    name: "t",
    version: "1.0.0",
    description: "Test CLI",
    useWhen: "Use when testing.",
    commands: [
      greet,
      defineCommandGroup({
        name: "pkg",
        summary: "Work with packages",
        description: "Package commands.",
        commands: [
          defineCommandGroup({
            name: "trust",
            summary: "Trust it",
            description: "Trust commands.",
            commands: [
              defineCommand({
                name: "ensure",
                summary: "Ensure trust",
                useWhen: "Use when trusting.",
                description: "Ensures trust.",
                input: z.object({
                  provider: z
                    .enum(["github", "gitlab"])
                    .default("github")
                    .describe("Provider"),
                }),
                examples: [
                  { args: [], description: "Default." },
                  { args: ["--provider", "gitlab"], description: "GitLab." },
                ],
                run: () => ({}),
                render: () => "",
              }),
            ],
          }),
        ],
      }),
    ],
  });

  async function script(shell: string) {
    const out: string[] = [];
    const code = await nested.run(["completion", shell], {
      cwd: "/",
      env: {},
      isAgent: false,
      stdout: (t) => out.push(t),
      stderr: () => undefined,
    });
    return { code, out: out.join("") };
  }

  it.each(["bash", "zsh", "fish"])(
    "covers nested commands, options and enum values for %s",
    async (shell) => {
      const { code, out } = await script(shell);
      expect(code).toBe(0);
      for (const word of [
        "greet",
        "pkg",
        "trust",
        "ensure",
        "provider",
        "times",
        "shout",
        "github",
        "gitlab",
      ]) {
        expect(out).toContain(word);
      }
    },
  );

  const have = (shell: string): boolean =>
    spawnSync(shell, ["-c", "true"]).status === 0;

  for (const [shell, flag] of [
    ["bash", "-n"],
    ["zsh", "-n"],
    ["fish", "--no-execute"],
  ] as const) {
    it.skipIf(!have(shell))(
      `generates a script that ${shell} can parse`,
      async () => {
        const { out } = await script(shell);
        const dir = mkdtempSync(join(tmpdir(), "completion-"));
        try {
          const file = join(dir, "script");
          writeFileSync(file, out);
          const result = spawnSync(shell, [flag, file]);
          expect(result.stderr.toString()).toBe("");
          expect(result.status).toBe(0);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
    );
  }

  it.skipIf(!have("bash"))(
    "completes nested commands and enum values in bash",
    async () => {
      const { out } = await script("bash");
      const probe = (words: string[]): string => {
        const run = spawnSync(
          "bash",
          [
            "-c",
            `${out}\nCOMP_WORDS=(${words.map((w) => `'${w}'`).join(" ")}); COMP_CWORD=$((\${#COMP_WORDS[@]} - 1)); _t_complete; echo "\${COMPREPLY[*]}"`,
          ],
          { encoding: "utf8" },
        );
        return run.stdout.trim();
      };
      expect(probe(["t", ""])).toBe("greet pkg help completion");
      expect(probe(["t", "pkg", "trust", ""])).toBe("ensure");
      expect(probe(["t", "pkg", "trust", "ensure", "--provider", ""])).toBe(
        "github gitlab",
      );
    },
  );

  it("keeps the name and description apart for zsh _describe", async () => {
    const { out } = await script("zsh");
    expect(out).toContain("'greet:Greet people'");
    expect(out).not.toContain("greet\\:Greet");
  });

  it("rejects an unknown shell with a usage error", async () => {
    expect((await script("powershell")).code).toBe(2);
  });

  it("reserves the completion command name", () => {
    expect(() =>
      createCli({
        name: "t",
        version: "1.0.0",
        description: "x",
        useWhen: "Use when x.",
        commands: [
          { ...greet, definition: { ...greet.definition, name: "completion" } },
        ],
      }),
    ).toThrow(/Reserved command name: completion/);
  });
});
