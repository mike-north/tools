import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createCli, type RunContext } from "./create-cli.ts";
import { defineCommand } from "./define-command.ts";

const greet = defineCommand({
  name: "greet",
  summary: "Greet people",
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

describe("createCli", () => {
  it("prints the version", async () => {
    expect(await run(["--version"])).toMatchObject({ code: 0, out: "1.2.3\n" });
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
    expect(out).toMatch(/^---\nname: t-greet\ndescription: Greet people\n---/);
    expect(out).toContain("- Pass every name in one call.");
  });

  it("prints a skill for the whole CLI", async () => {
    const { code, out } = await run(["--skill"]);
    expect(code).toBe(0);
    expect(out).toContain("- `t greet`: Greet people");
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
