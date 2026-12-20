import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { buildCli } from "../../cli.ts";
import { escapeData, escapeProperty } from "./output.ts";
import { PINNED_PATTERNS_REF } from "./patterns.ts";
import { loadRules } from "./rules.ts";
import { numberLines, parseHits } from "./transient.ts";

// Never the real database: these tests run offline unless they stub fetch.
const RULES = `patterns:
  - pattern: {name: AWS key, regex: 'AKIA[0-9A-Z]{16}', confidence: high}
  - pattern: {name: AWS key (loose), regex: 'AKIA[0-9A-Z]{12,}', confidence: high}
  - pattern: {name: Internal host, regex: '[a-z]+\\.corp\\.internal', confidence: low}
  - pattern: {name: Broken, regex: '(unclosed', confidence: high}
  - pattern: {name: Lookbehind PCRE, regex: '(?<name>x)(?P=name)', confidence: high}
  - pattern: {name: Insensitive, regex: '(?i)hunter2hunter2', confidence: high}
`;
const KEY = "AKIAABCDEFGHIJKLMNOP";
const KEY2 = "AKIAZYXWVUTSRQPONMLK";

let dir: string;
let rulesFile: string;

function tree(files: Record<string, string | Buffer>): void {
  for (const [name, content] of Object.entries(files)) {
    const path = join(dir, name);
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, content);
  }
}

async function audit(
  args: string[],
  env: Record<string, string | undefined> = {},
): Promise<{ code: number; out: string; err: string }> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await buildCli().run(["skill-audit", ...args], {
    cwd: dir,
    env: { XDG_CACHE_HOME: join(dir, ".cache"), ...env },
    isAgent: false,
    stdout: (t) => out.push(t),
    stderr: (t) => err.push(t),
  });
  return { code, out: out.join(""), err: err.join("") };
}

const withRules = (...args: string[]): string[] => [
  ...args,
  "--patterns-file",
  rulesFile,
];

function expectNoLeak(
  result: { out: string; err: string },
  ...secrets: string[]
): void {
  for (const secret of secrets) {
    expect(result.out).not.toContain(secret);
    expect(result.err).not.toContain(secret);
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "skill-audit-"));
  rulesFile = join(dir, "rules.yml");
  writeFileSync(rulesFile, RULES);
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

describe("loadRules", () => {
  it("filters by confidence, maps (?i), and counts unusable regexes", () => {
    const high = loadRules(RULES, "high");
    expect(high.rules.map((r) => r.name)).toEqual([
      "AWS key",
      "AWS key (loose)",
      "Insensitive",
    ]);
    expect(high.skipped).toBe(2);
    expect(high.rules[2]?.regex.flags).toBe("i");
    expect(loadRules(RULES, "low").rules).toHaveLength(4);
  });

  it("tolerates a document with no patterns", () => {
    expect(loadRules("nothing: here", "high")).toEqual({
      rules: [],
      skipped: 0,
    });
  });
});

describe("skill-audit: passes", () => {
  it("passes with a notice when the folder is missing", async () => {
    const result = await audit(withRules());
    expect(result.code).toBe(0);
    expect(result.err).toContain(".claude/skills does not exist");
  });

  it("passes on an empty folder", async () => {
    mkdirSync(join(dir, ".claude/skills"), { recursive: true });
    const result = await audit(withRules());
    expect(result.code).toBe(0);
    expect(result.err).toMatch(
      /Scanning 0 files with 3 patterns \(2 skipped\)/,
    );
  });

  it("passes on prose and code samples", async () => {
    tree({
      ".claude/skills/a/SKILL.md":
        "# Deploy\n\nRun `aws s3 ls` with your profile.\n\n```ts\nconst key = process.env.AWS_KEY;\n```\n",
    });
    expect((await audit(withRules())).code).toBe(0);
  });

  it("ignores low-confidence rules by default", async () => {
    tree({ ".claude/skills/a/SKILL.md": "see build.corp.internal\n" });
    expect((await audit(withRules())).code).toBe(0);
  });

  it("skips binary and oversized files and lists them", async () => {
    tree({
      ".claude/skills/a/img.bin": Buffer.from(`\0${KEY}`),
      ".claude/skills/a/big.md": `${"x".repeat(600 * 1024)}\n${KEY}\n`,
      ".claude/skills/node_modules/x.md": KEY,
    });
    const result = await audit(withRules("--format", "json"));
    expect(result.code).toBe(0);
    expect(JSON.parse(result.out)).toMatchObject({
      files: 0,
      skippedFiles: [
        { file: ".claude/skills/a/big.md", reason: "too-large" },
        { file: ".claude/skills/a/img.bin", reason: "binary" },
      ],
    });
  });
});

describe("skill-audit: finds secrets", () => {
  it("reports file, line and rule, and exits 1", async () => {
    tree({ ".claude/skills/a/SKILL.md": `# Skill\nkey: ${KEY}\n` });
    const result = await audit(withRules("--format", "human"));
    expect(result.code).toBe(1);
    expect(result.out).toContain(".claude/skills/a/SKILL.md:2  AWS key\n");
    expectNoLeak(result, KEY);
  });

  it("finds keys in nested and non-Markdown files", async () => {
    tree({
      ".claude/skills/a/resources/x.md": `${KEY}\n`,
      ".claude/skills/a/config.json": `{"k": "${KEY}"}\r\n`,
    });
    const result = await audit(withRules("--format", "json"));
    expect(result.code).toBe(1);
    const files = (
      JSON.parse(result.out) as { secrets: { file: string }[] }
    ).secrets.map((s) => s.file);
    expect(new Set(files)).toEqual(
      new Set([
        ".claude/skills/a/resources/x.md",
        ".claude/skills/a/config.json",
      ]),
    );
  });

  it("uses low-confidence rules when asked", async () => {
    tree({ ".claude/skills/a/SKILL.md": "see build.corp.internal\n" });
    const result = await audit(withRules("--min-confidence", "low"));
    expect(result.code).toBe(1);
    expect(result.out).toContain("Internal host");
  });

  it("reports two secrets on two lines, and every matching rule", async () => {
    tree({ ".claude/skills/a/SKILL.md": `${KEY}\nok\n${KEY2}\n` });
    const result = await audit(withRules("--format", "json"));
    expect(result.code).toBe(1);
    expect(JSON.parse(result.out)).toMatchObject({
      patterns: { ref: null, source: "file", used: 3, skipped: 2 },
      secrets: [
        { file: ".claude/skills/a/SKILL.md", line: 1, rule: "AWS key" },
        { file: ".claude/skills/a/SKILL.md", line: 1, rule: "AWS key (loose)" },
        { file: ".claude/skills/a/SKILL.md", line: 3, rule: "AWS key" },
        { file: ".claude/skills/a/SKILL.md", line: 3, rule: "AWS key (loose)" },
      ],
    });
  });

  it.each(["human", "json", "toon", "github"])(
    "never prints the match in %s output",
    async (format) => {
      tree({ ".claude/skills/a/SKILL.md": `x ${KEY} HUNTER2hunter2\n` });
      const result = await audit(withRules("--format", format));
      expect(result.code).toBe(1);
      expectNoLeak(result, KEY, "HUNTER2hunter2");
    },
  );

  it("defaults to annotations in GitHub Actions", async () => {
    tree({ ".claude/skills/a/SKILL.md": `\n${KEY}\n` });
    const result = await audit(withRules(), { GITHUB_ACTIONS: "true" });
    expect(result.out).toContain(
      "::error file=.claude/skills/a/SKILL.md,line=2::Possible secret (AWS key). The match is not shown.",
    );
  });

  it("cannot forge annotations through file or rule names", async () => {
    const evil = `patterns:\n  - pattern: {name: "x%0A::error::forged\\nfake", regex: 'AKIA[0-9A-Z]{16}', confidence: high}\n`;
    writeFileSync(rulesFile, evil);
    tree({ [".claude/skills/a,b:c%0A\n::error::x.md"]: KEY });
    const result = await audit(withRules("--format", "github"));
    const lines = result.out.trimEnd().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "::error file=.claude/skills/a%2Cb%3Ac%250A%0A%3A%3Aerror%3A%3Ax.md,line=1::Possible secret (x%250A::error::forged%0Afake). The match is not shown.",
    );
    const human = await audit(withRules("--format", "human"));
    expect(human.out.trimEnd().split("\n")).toHaveLength(2);
  });
});

describe("skill-audit: errors", () => {
  it.each([["main"], ["24984df"], [PINNED_PATTERNS_REF.toUpperCase()]])(
    "rejects --patterns-ref %s",
    async (ref) => {
      const result = await audit(["--patterns-ref", ref]);
      expect(result.code).toBe(2);
      expect(result.err).toContain("full 40-character commit SHA");
    },
  );

  it("fails closed when the fetch 404s", async () => {
    tree({ ".claude/skills/a/SKILL.md": "clean\n" });
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("nope", { status: 404 })),
    );
    const result = await audit([]);
    expect(result.code).toBe(2);
    expect(result.err).toContain("HTTP 404");
  });

  it("fails closed when the network is down", async () => {
    tree({ ".claude/skills/a/SKILL.md": "clean\n" });
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("fetch failed")));
    const result = await audit(["--format", "github"]);
    expect(result.code).toBe(2);
    expect(result.err).toMatch(/^::error::Could not fetch patterns/);
  });

  it("fails closed when the rules have nothing usable", async () => {
    tree({ ".claude/skills/a/SKILL.md": "clean\n" });
    writeFileSync(rulesFile, "patterns: []\n");
    expect((await audit(withRules())).code).toBe(2);
  });

  it("fetches at the pinned ref once, then uses the cache", async () => {
    tree({ ".claude/skills/a/SKILL.md": `${KEY}\n` });
    const fetched: string[] = [];
    vi.stubGlobal("fetch", (url: string) => {
      fetched.push(url);
      return Promise.resolve(new Response(RULES));
    });
    const first = await audit(["--format", "json"]);
    const second = await audit(["--format", "json"]);
    expect(fetched).toEqual([
      `https://raw.githubusercontent.com/mazen160/secrets-patterns-db/${PINNED_PATTERNS_REF}/db/rules-stable.yml`,
    ]);
    expect(first.code).toBe(1);
    expect(JSON.parse(first.out)).toMatchObject({
      patterns: { ref: PINNED_PATTERNS_REF, source: "fetch" },
    });
    expect(JSON.parse(second.out)).toMatchObject({
      patterns: { source: "cache" },
    });
    expect(first.err).toContain(
      `Patterns: secrets-patterns-db@${PINNED_PATTERNS_REF.slice(0, 7)}`,
    );
  });

  it("needs ANTHROPIC_API_KEY for --transient", async () => {
    const result = await audit(withRules("--transient"));
    expect(result.code).toBe(2);
    expect(result.err).toContain("ANTHROPIC_API_KEY");
  });
});

describe("skill-audit --transient", () => {
  let server: Server;
  let baseURL: string;
  let reply: { status: number; text: string };
  const requests: { model: string; content: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (chunk: Buffer) => (body += chunk.toString()));
      req.on("end", () => {
        const parsed = JSON.parse(body) as {
          model: string;
          messages: { content: string }[];
        };
        requests.push({
          model: parsed.model,
          content: parsed.messages[0]?.content ?? "",
        });
        res.writeHead(reply.status, { "content-type": "application/json" });
        res.end(
          reply.status === 200
            ? JSON.stringify({
                id: "msg_1",
                type: "message",
                role: "assistant",
                model: parsed.model,
                content: [{ type: "text", text: reply.text }],
                stop_reason: "end_turn",
                stop_sequence: null,
                usage: { input_tokens: 1, output_tokens: 1 },
              })
            : JSON.stringify({
                type: "error",
                error: { type: "invalid_request_error", message: "bad" },
              }),
        );
      });
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    baseURL = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(() => {
    server.close();
  });

  const env = (): Record<string, string> => ({
    ANTHROPIC_API_KEY: "test-key",
    ANTHROPIC_BASE_URL: baseURL,
  });

  it("warns at the reported line and still exits 0", async () => {
    requests.length = 0;
    reply = {
      status: 200,
      text: 'Found one:\n[{"line": 3, "text": "time-bound TODO"}]',
    };
    tree({
      ".claude/skills/a/SKILL.md": "# Skill\n\nTODO: finish this week\n",
      ".claude/skills/a/script.sh": "echo hi\n",
    });
    const result = await audit(
      withRules("--transient", "--format", "github"),
      env(),
    );
    expect(result.code).toBe(0);
    expect(result.out).toContain(
      "::warning file=.claude/skills/a/SKILL.md,line=3::Transient content: time-bound TODO",
    );
    expect(requests).toEqual([
      {
        model: "claude-haiku-5-5",
        content: "1: # Skill\n2: \n3: TODO: finish this week\n4: ",
      },
    ]);
  });

  it.each(["[]", "Looks durable to me.", "[{not json"])(
    "treats a reply of %j as no warnings",
    async (text) => {
      reply = { status: 200, text };
      tree({ ".claude/skills/a/SKILL.md": "# Skill\n" });
      const result = await audit(
        withRules("--transient", "--format", "json"),
        env(),
      );
      expect(result.code).toBe(0);
      expect(JSON.parse(result.out)).toMatchObject({ transient: [] });
    },
  );

  it("never sends a file with a possible secret", async () => {
    requests.length = 0;
    reply = { status: 200, text: "[]" };
    tree({ ".claude/skills/a/SKILL.md": `${KEY}\n` });
    const result = await audit(withRules("--transient"), env());
    expect(result.code).toBe(1);
    expect(requests).toEqual([]);
  });

  it("exits 2 when the API returns an error", async () => {
    reply = { status: 400, text: "" };
    tree({ ".claude/skills/a/SKILL.md": "# Skill\n" });
    const result = await audit(
      withRules("--transient", "--transient-model", "some-model"),
      env(),
    );
    expect(result.code).toBe(2);
    expect(result.err).toContain("Anthropic API error 400");
  });
});

describe("transient helpers", () => {
  it("parses hits out of prose and drops malformed entries", () => {
    expect(
      parseHits(
        'Here: [{"line": 3, "text": "dated"}, {"x": 1}, {"line": 0, "text": "no"}]',
      ),
    ).toEqual([{ line: 3, text: "dated" }]);
    expect(parseHits("no issues")).toEqual([]);
    expect(parseHits('{"line": 1}')).toEqual([]);
  });

  it("cuts long input at a line boundary", () => {
    const { text, truncated } = numberLines(
      "y".repeat(30_000) + "\n" + "z".repeat(30_000),
    );
    expect(truncated).toBe(true);
    expect(text).toBe(`1: ${"y".repeat(30_000)}`);
  });
});

describe("annotation escaping", () => {
  it("escapes data and properties", () => {
    expect(escapeData("a%b\r\nc")).toBe("a%25b%0D%0Ac");
    expect(escapeProperty("a:b,c")).toBe("a%3Ab%2Cc");
  });
});
