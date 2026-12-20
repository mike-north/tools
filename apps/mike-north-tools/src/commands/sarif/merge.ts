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
  tool: { driver: { name?: string; rules?: Rule[]; [key: string]: unknown } };
  results?: Finding[];
  artifacts?: { location?: Location; [key: string]: unknown }[];
  invocations?: Invocation[];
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

/**
 * Makes a location URI relative to `root`, so it does not depend on the
 * machine that produced the report. Relative URIs are taken as already
 * relative to the root.
 */
function relativize(location: Location, root: string): void {
  if (location.uri === undefined) return;
  let path: string;
  if (/^file:/i.test(location.uri)) path = fileURLToPath(location.uri);
  else if (isAbsolute(location.uri)) path = location.uri;
  else if (/^[a-z][a-z0-9+.-]*:/i.test(location.uri)) return;
  else path = resolve(root, decodeURIComponent(location.uri));
  const rel = relative(root, path);
  if (isAbsolute(rel) || rel === ".." || rel.startsWith(`..${sep}`)) {
    throw new Error(`A finding is in ${path}, outside ${root}.`);
  }
  location.uri = rel.split(sep).map(encodeURIComponent).join("/");
}

function locationsOf(run: Run): Location[] {
  const found: Location[] = [];
  for (const artifact of run.artifacts ?? [])
    if (artifact.location !== undefined) found.push(artifact.location);
  const notifications = (run.invocations ?? []).flatMap(
    (i) => i.toolConfigurationNotifications ?? [],
  );
  for (const finding of [...(run.results ?? []), ...notifications]) {
    for (const loc of finding.locations ?? []) {
      const art = loc.physicalLocation?.artifactLocation;
      if (art !== undefined) found.push(art);
    }
  }
  return found;
}

/**
 * Combines runs of the same tool (same driver name) into one run, with rule
 * metadata, artifacts and findings merged; runs of different tools stay
 * separate. `ruleIndex` and artifact `index` values are rebuilt.
 */
function mergeRuns(runs: readonly Run[], root: string): Run[] {
  const groups = new Map<string, Run[]>();
  for (const run of runs) {
    for (const loc of locationsOf(run)) relativize(loc, root);
    const key = run.tool.driver.name ?? "";
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }
  return [...groups.values()].map((group) => {
    const [first] = group as [Run, ...Run[]];
    const rules = new Map<string, Rule>();
    const artifactIndex = new Map<string, number>();
    const artifacts: NonNullable<Run["artifacts"]> = [];
    const results: Finding[] = [];
    const notifications: Finding[] = [];
    let successful = true;
    for (const run of group) {
      const own = run.tool.driver.rules ?? [];
      for (const rule of own) if (!rules.has(rule.id)) rules.set(rule.id, rule);
      for (const artifact of run.artifacts ?? []) {
        const uri = artifact.location?.uri;
        if (uri !== undefined && !artifactIndex.has(uri)) {
          artifactIndex.set(uri, artifacts.length);
          artifacts.push(artifact);
        }
      }
      results.push(...(run.results ?? []));
      for (const invocation of run.invocations ?? []) {
        if (invocation.executionSuccessful === false) successful = false;
        notifications.push(
          ...(invocation.toolConfigurationNotifications ?? []),
        );
      }
    }
    const ruleList = [...rules.values()];
    const ruleIndex = new Map(ruleList.map((r, i) => [r.id, i]));
    for (const result of results) {
      const index =
        result.ruleId === undefined ? undefined : ruleIndex.get(result.ruleId);
      if (index === undefined) delete result.ruleIndex;
      else result.ruleIndex = index;
      for (const loc of result.locations ?? []) {
        const art = loc.physicalLocation?.artifactLocation;
        if (art?.uri === undefined) continue;
        const i = artifactIndex.get(art.uri);
        if (i === undefined) delete art.index;
        else art.index = i;
      }
    }
    const merged: Run = {
      ...first,
      tool: { driver: { ...first.tool.driver, rules: ruleList } },
      results,
      invocations: [
        {
          executionSuccessful: successful,
          ...(notifications.length > 0
            ? { toolConfigurationNotifications: notifications }
            : {}),
        },
      ],
    };
    if (artifacts.length > 0) merged.artifacts = artifacts;
    else delete merged.artifacts;
    return merged;
  });
}

/**
 * Merges the reports into one SARIF file at `output`. Every input must exist
 * and parse; otherwise nothing is written and a stale `output` is removed, so
 * a partial analysis is never mistaken for a complete one.
 */
export function mergeReports(options: {
  readonly inputs: readonly string[];
  readonly root: string;
  readonly output: string;
}): MergeReport {
  const { inputs, root, output } = options;
  rmSync(output, { force: true });
  const missing = inputs.filter((file) => !existsSync(file));
  if (missing.length > 0)
    throw new Error(
      `Missing reports: ${missing.map((f) => relative(root, f) || f).join(", ")}. Nothing was written.`,
    );
  if (inputs.length === 0) throw new Error("No reports to merge.");
  const runs = mergeRuns(inputs.flatMap(readRuns), root);
  const log = {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs,
  };
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, `${JSON.stringify(log, null, 2)}\n`);
  return {
    output,
    inputs,
    runs: runs.length,
    findings: runs.reduce((n, r) => n + (r.results?.length ?? 0), 0),
  };
}

export function renderMerge(report: MergeReport): string {
  return report.output === null
    ? "Nothing written."
    : `Wrote ${report.output}: ${String(report.findings)} findings from ${String(report.inputs.length)} reports in ${String(report.runs)} runs.`;
}
