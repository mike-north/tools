import formatSarif from "@microsoft/eslint-formatter-sarif";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

/** Rule id given to ESLint messages that are fatal and have no rule. */
const PARSE_ERROR_RULE = "eslint/parse-error";

type Json = Record<string, unknown>;

interface Location {
  uri?: string;
  uriBaseId?: string;
  index?: number;
  [key: string]: unknown;
}

interface Finding {
  ruleId?: string;
  ruleIndex?: number;
  locations?: { physicalLocation?: { artifactLocation?: Location } }[];
  [key: string]: unknown;
}

interface Rule {
  id: string;
  [key: string]: unknown;
}

interface Invocation {
  executionSuccessful?: boolean;
  toolConfigurationNotifications?: Finding[];
  [key: string]: unknown;
}

interface Run {
  tool: {
    driver: { name?: string; rules?: Rule[]; [key: string]: unknown };
    extensions?: unknown[];
  };
  results?: Finding[];
  artifacts?: {
    location?: Location;
    parentIndex?: number;
    [key: string]: unknown;
  }[];
  invocations?: Invocation[];
  originalUriBaseIds?: Record<string, { uri?: string }>;
  automationDetails?: { id?: string };
  [key: string]: unknown;
}

export interface MergeReport {
  /** Absolute path of the merged file, or null when nothing was written. */
  readonly output: string | null;
  readonly inputs: readonly string[];
  readonly runs: number;
  readonly findings: number;
}

interface EslintMessage {
  fatal?: boolean;
  ruleId?: string | null;
  [key: string]: unknown;
}

interface EslintResult {
  messages?: EslintMessage[];
  [key: string]: unknown;
}

interface EslintReport {
  results: EslintResult[];
  rulesMeta: Json;
}

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** An ESLint JSON report: a results array, or `{results, metadata}`. */
function eslintInput(data: unknown): EslintReport | undefined {
  if (Array.isArray(data))
    return { results: data as EslintResult[], rulesMeta: {} };
  if (isObject(data) && Array.isArray(data["results"])) {
    const metadata = data["metadata"];
    const rulesMeta = isObject(metadata) ? metadata["rulesMeta"] : undefined;
    return {
      results: data["results"] as EslintResult[],
      rulesMeta: isObject(rulesMeta) ? rulesMeta : {},
    };
  }
  return undefined;
}

/**
 * Turns an ESLint JSON report into SARIF. A fatal message without a rule
 * (a parse error) gets its own rule so that it shows up as a finding.
 */
function eslintToRuns({ results, rulesMeta }: EslintReport): Run[] {
  const withRules = results.map((result) => ({
    ...result,
    messages: (result.messages ?? []).map((m) =>
      m.fatal === true && !m.ruleId ? { ...m, ruleId: PARSE_ERROR_RULE } : m,
    ),
  }));
  const meta = {
    ...rulesMeta,
    [PARSE_ERROR_RULE]: {
      type: "problem",
      docs: { description: "File could not be parsed" },
    },
  };
  const sarif = JSON.parse(formatSarif(withRules, { rulesMeta: meta })) as {
    runs: Run[];
  };
  for (const run of sarif.runs)
    run.invocations ??= [{ executionSuccessful: true }];
  return sarif.runs;
}

/** Reads one input as SARIF runs, whatever tool wrote it. */
function readRuns(file: string): Run[] {
  let data: unknown;
  try {
    data = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(
      `${file} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
  if (isObject(data) && Array.isArray(data["runs"]))
    return data["runs"] as Run[];
  const eslint = eslintInput(data);
  if (eslint !== undefined) return eslintToRuns(eslint);
  throw new Error(`${file} is neither a SARIF log nor an ESLint JSON report.`);
}

/** One report to merge, and the folder its relative file URIs are relative to. */
export interface ReportInput {
  readonly file: string;
  readonly baseDir: string;
}

/** Calls `visit` on every `artifactLocation` anywhere in the value. */
function eachArtifactLocation(value: unknown, visit: (l: Location) => void) {
  if (Array.isArray(value)) {
    for (const item of value) eachArtifactLocation(item, visit);
  } else if (isObject(value)) {
    for (const [key, child] of Object.entries(value)) {
      if (key === "artifactLocation" && isObject(child))
        visit(child);
      eachArtifactLocation(child, visit);
    }
  }
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/**
 * Makes a location URI relative to `root`, so it does not depend on the
 * machine that produced the report. A relative URI is resolved against its
 * `uriBaseId` when that names a file: base, otherwise against `baseDir`.
 */
function relativize(
  location: Location,
  run: Run,
  root: string,
  baseDir: string,
): void {
  if (location.uri === undefined) return;
  let path: string;
  if (/^file:/i.test(location.uri)) path = fileURLToPath(location.uri);
  else if (isAbsolute(location.uri)) path = location.uri;
  else if (/^[a-z][a-z0-9+.-]*:/i.test(location.uri)) return;
  else {
    const base =
      location.uriBaseId === undefined
        ? undefined
        : run.originalUriBaseIds?.[location.uriBaseId]?.uri;
    const baseDirectory =
      base !== undefined && /^file:/i.test(base)
        ? fileURLToPath(base)
        : baseDir;
    path = resolve(baseDirectory, safeDecode(location.uri));
  }
  const rel = relative(root, path);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`)) {
    throw new Error(`A finding is in ${path}, outside ${root}.`);
  }
  location.uri = rel.split(sep).map(encodeURIComponent).join("/");
  delete location.uriBaseId;
}

/** Runs that cannot be merged safely (rules in extensions) stay on their own. */
function hasExtensions(run: Run): boolean {
  return (
    Array.isArray(run.tool.extensions) ||
    (run.results ?? []).some((r) => {
      const rule = r["rule"] as { toolComponent?: unknown } | undefined;
      return rule?.toolComponent !== undefined;
    })
  );
}

/**
 * Combines runs of the same tool and category (same driver name and
 * `automationDetails.id`) into one run, with rule metadata and artifacts
 * merged, findings kept, and every `ruleIndex` and artifact `index` rebuilt.
 * Runs of different tools stay separate. A run whose rules live in tool
 * extensions is never combined.
 */
function mergeRuns(
  runs: readonly { run: Run; baseDir: string }[],
  root: string,
): Run[] {
  const groups = new Map<string, Run[]>();
  runs.forEach(({ run, baseDir }, n) => {
    // Index-only locations name an artifact of this run; make them uri-based
    // first, since indexes mean something else once runs are combined.
    eachArtifactLocation(run, (l) => {
      if (l.uri === undefined && l.index !== undefined) {
        const uri = run.artifacts?.[l.index]?.location?.uri;
        if (uri !== undefined) l.uri = uri;
      }
    });
    const parentUris = (run.artifacts ?? []).map((a) =>
      a.parentIndex === undefined
        ? undefined
        : run.artifacts?.[a.parentIndex]?.location?.uri,
    );
    for (const artifact of run.artifacts ?? [])
      if (artifact.location !== undefined)
        relativize(artifact.location, run, root, baseDir);
    eachArtifactLocation(run, (l) => {
      relativize(l, run, root, baseDir);
    });
    (run.artifacts ?? []).forEach((artifact, i) => {
      const parent = parentUris[i];
      delete artifact.parentIndex;
      if (parent !== undefined) (artifact as Json)["parentUri"] = parent;
    });
    delete run.originalUriBaseIds;
    const key = hasExtensions(run)
      ? `#${String(n)}`
      : JSON.stringify([
          run.tool.driver.name ?? "",
          run.automationDetails?.id ?? "",
        ]);
    groups.set(key, [...(groups.get(key) ?? []), run]);
  });
  return [...groups.values()].map((group) => {
    const [first] = group as [Run, ...Run[]];
    const rules = new Map<string, Rule>();
    const artifactIndex = new Map<string, number>();
    const artifacts: NonNullable<Run["artifacts"]> = [];
    const results: Finding[] = [];
    const invocations: Invocation[] = [];
    for (const run of group) {
      for (const rule of run.tool.driver.rules ?? [])
        if (!rules.has(rule.id)) rules.set(rule.id, rule);
      for (const artifact of run.artifacts ?? []) {
        const uri = artifact.location?.uri;
        if (uri !== undefined && !artifactIndex.has(uri)) {
          artifactIndex.set(uri, artifacts.length);
          artifacts.push(artifact);
        }
      }
      results.push(...(run.results ?? []));
      invocations.push(...(run.invocations ?? []));
    }
    for (const artifact of artifacts) {
      const parentUri = (artifact as Json)["parentUri"];
      delete (artifact as Json)["parentUri"];
      const parent =
        typeof parentUri === "string"
          ? artifactIndex.get(parentUri)
          : undefined;
      if (parent !== undefined) artifact.parentIndex = parent;
    }
    const ruleList = [...rules.values()];
    const ruleIndex = new Map(ruleList.map((r, i) => [r.id, i]));
    for (const result of results) {
      const index =
        result.ruleId === undefined ? undefined : ruleIndex.get(result.ruleId);
      if (index === undefined) delete result.ruleIndex;
      else result.ruleIndex = index;
      const rule = result["rule"] as { index?: number } | undefined;
      if (rule !== undefined) delete rule.index;
    }
    eachArtifactLocation({ results }, (l) => {
      const i = l.uri === undefined ? undefined : artifactIndex.get(l.uri);
      if (i === undefined) delete l.index;
      else l.index = i;
    });
    const merged: Run = {
      ...first,
      tool: { driver: { ...first.tool.driver, rules: ruleList } },
      results,
    };
    if (invocations.length > 0) merged.invocations = invocations;
    else delete merged.invocations;
    if (artifacts.length > 0) merged.artifacts = artifacts;
    else delete merged.artifacts;
    return merged;
  });
}

/**
 * Merges the reports into one SARIF file at `output`. Every input must exist
 * and parse; otherwise nothing is written and an older `output` is removed,
 * so a partial analysis is never mistaken for a complete one. The output
 * may not be one of the inputs.
 */
export function mergeReports(options: {
  readonly inputs: readonly ReportInput[];
  readonly root: string;
  readonly output: string;
}): MergeReport {
  const { inputs, root, output } = options;
  if (inputs.some((i) => resolve(i.file) === resolve(output)))
    throw new Error(`The output ${output} is also an input; pick another.`);
  rmSync(output, { force: true });
  const missing = inputs.filter((i) => !existsSync(i.file));
  if (missing.length > 0)
    throw new Error(
      `Missing reports: ${missing.map((i) => relative(root, i.file) || i.file).join(", ")}. Nothing was written.`,
    );
  if (inputs.length === 0) throw new Error("No reports to merge.");
  const runs = mergeRuns(
    inputs.flatMap(({ file, baseDir }) =>
      readRuns(file).map((run) => ({ run, baseDir })),
    ),
    root,
  );
  const log = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs,
  };
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(log, null, 2)}\n`);
  return {
    output,
    inputs: inputs.map((i) => i.file),
    runs: runs.length,
    findings: runs.reduce((n, r) => n + (r.results?.length ?? 0), 0),
  };
}

export function renderMerge(report: MergeReport): string {
  return report.output === null
    ? "Nothing written."
    : `Wrote ${report.output}: ${String(report.findings)} findings from ${String(report.inputs.length)} reports in ${String(report.runs)} runs.`;
}
