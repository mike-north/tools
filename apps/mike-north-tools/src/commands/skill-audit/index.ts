import { defineCommand, type Command } from "@mike-north-tools/cli";
import { existsSync, statSync } from "node:fs";
import { relative, resolve } from "node:path";
import { z } from "zod";
import { renderGithub, renderGithubError, renderHuman } from "./output.ts";
import {
  isFullSha,
  PINNED_PATTERNS_REF,
  resolvePatterns,
  type PatternsSource,
} from "./patterns.ts";
import { CONFIDENCES, loadRules } from "./rules.ts";
import { readTree, scanText, type Secret, type SkippedFile } from "./scan.ts";
import { transientChecker } from "./transient.ts";

interface TransientWarning {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

export interface SkillAuditResult {
  readonly path: string;
  /** False when `path` does not exist; nothing was scanned. */
  readonly found: boolean;
  readonly patterns: {
    /** Commit of secrets-patterns-db, or null with `--patterns-file`. */
    readonly ref: string | null;
    readonly source: PatternsSource;
    readonly used: number;
    readonly skipped: number;
  } | null;
  readonly files: number;
  readonly skippedFiles: readonly SkippedFile[];
  readonly secrets: readonly Secret[];
  readonly transient: readonly TransientWarning[];
}

const DEFAULT_MODEL = "claude-haiku-5-5";

const input = z.object({
  path: z
    .string()
    .default(".claude/skills")
    .describe("Folder to audit. If it does not exist, the audit passes."),
  patternsRef: z
    .string()
    .refine(isFullSha, "must be a full 40-character commit SHA")
    .default(PINNED_PATTERNS_REF)
    .describe("Commit of mazen160/secrets-patterns-db to fetch the rules from"),
  patternsFile: z
    .string()
    .optional()
    .describe(
      "Local rules-stable.yml to use instead of fetching (offline, tests)",
    ),
  minConfidence: z
    .enum(CONFIDENCES)
    .default("high")
    .describe("Lowest rule confidence to use"),
  transient: z
    .boolean()
    .default(false)
    .describe(
      "Also warn about transient content in skill Markdown, using a model. Sends skill text to the Anthropic API; needs ANTHROPIC_API_KEY",
    ),
  transientModel: z
    .string()
    .min(1)
    .default(DEFAULT_MODEL)
    .describe("Model for the transient check"),
});

export function skillAuditCommand(): Command {
  return defineCommand({
    name: "skill-audit",
    since: "0.1.0",
    summary: "Scan a skills folder for secrets before it is committed",
    useWhen:
      "Use when adding or editing agent skills (.claude/skills or similar), before committing or publishing them, or in a pre-commit hook or CI job that guards a skills folder.",
    description:
      "Scans every file under a skills folder (default .claude/skills) for secrets, with rules from mazen160/secrets-patterns-db fetched at a pinned commit and cached per user, never written to the repo. Findings name the file, line and rule, never the matched text. Binary files, files over 512 KB, .git and node_modules are skipped. With --transient, also asks a model to flag task lists, dated status and other transient wording in the Markdown; those are warnings only. Exits 0 when clean, 1 when a possible secret is found, 2 on a usage or runtime error, including when the rules cannot be fetched.",
    input,
    positionals: ["path"],
    examples: [
      {
        args: [],
        description:
          "Scans .claude/skills with the high-confidence rules at the pinned commit.",
      },
      {
        args: ["skills", "--min-confidence", "medium", "--format", "json"],
        description:
          "Scans ./skills with medium- and high-confidence rules and prints JSON.",
      },
      {
        args: ["--transient", "--format", "github"],
        description:
          "Also flags transient content with a model, and prints GitHub workflow annotations.",
      },
    ],
    agentNotes: [
      "Exit 1 means a possible secret: open the reported file and line, remove the secret, and rotate it if it was real. The tool never prints the match.",
      "Binary files and files over 512 KB are skipped and listed under skippedFiles.",
      "Only pass --transient when the user agrees to send skill text to the Anthropic API. Files with a possible secret are never sent.",
    ],
    errorExitCode: 2,
    formats: {
      github: {
        description:
          "GitHub Actions workflow annotations. The default when GITHUB_ACTIONS is true.",
        render: renderGithub,
        renderError: renderGithubError,
        isDefault: (env) => env["GITHUB_ACTIONS"] === "true",
      },
    },
    async run(options, { cwd, env, log }): Promise<SkillAuditResult> {
      const apiKey = env["ANTHROPIC_API_KEY"] ?? "";
      if (options.transient && apiKey === "") {
        throw new Error(
          "--transient needs ANTHROPIC_API_KEY in the environment.",
        );
      }
      const root = resolve(cwd, options.path);
      const empty = {
        path: options.path,
        found: false,
        patterns: null,
        files: 0,
        skippedFiles: [],
        secrets: [],
        transient: [],
      };
      if (!existsSync(root)) {
        log(`${options.path} does not exist; nothing to audit.`);
        return empty;
      }
      if (!statSync(root).isDirectory()) {
        throw new Error(`${options.path} is not a directory.`);
      }

      const patterns = await resolvePatterns({
        ref: options.patternsRef,
        file: options.patternsFile,
        cwd,
        env,
        isUsable: (text) => {
          try {
            return loadRules(text, "low").rules.length > 0;
          } catch {
            return false;
          }
        },
      });
      const { rules, skipped } = loadRules(
        patterns.text,
        options.minConfidence,
      );
      if (rules.length === 0) {
        throw new Error(
          "No usable rules were loaded, so the folder cannot be checked.",
        );
      }

      const tree = readTree(root, cwd);
      const label =
        options.patternsFile === undefined
          ? `secrets-patterns-db@${options.patternsRef.slice(0, 7)}`
          : `file ${relative(cwd, resolve(cwd, options.patternsFile))}`;
      log(
        `Scanning ${String(tree.files.length)} files with ${String(rules.length)} patterns (${String(skipped)} skipped). Patterns: ${label}`,
      );

      const secrets = tree.files.flatMap((f) =>
        scanText(f.file, f.text, rules),
      );

      const transient: TransientWarning[] = [];
      if (options.transient) {
        const checker = transientChecker({
          apiKey,
          model: options.transientModel,
          baseURL: env["ANTHROPIC_BASE_URL"],
        });
        const withSecrets = new Set(secrets.map((s) => s.file));
        for (const f of tree.files) {
          if (!/\.mdx?$/i.test(f.file)) continue;
          if (withSecrets.has(f.file)) {
            log(
              `Not sending ${f.file} for the transient check: it may hold a secret.`,
            );
            continue;
          }
          for (const hit of await checker.check(f.text)) {
            transient.push({ file: f.file, ...hit });
          }
        }
      }

      return {
        ...empty,
        found: true,
        patterns: {
          ref: options.patternsFile === undefined ? options.patternsRef : null,
          source: patterns.source,
          used: rules.length,
          skipped,
        },
        files: tree.files.length,
        skippedFiles: tree.skipped,
        secrets,
        transient,
      };
    },
    render: renderHuman,
    exitCode: (result) => (result.secrets.length > 0 ? 1 : 0),
  });
}
