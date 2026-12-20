import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { parse, type ParseError } from "jsonc-parser";
import type { WorkspacePackage } from "../../workspace/workspace.ts";

export const ROLLUPS = ["alpha", "beta", "public", "untrimmed"] as const;
export type Rollup = (typeof ROLLUPS)[number];

const ROLLUP_KEY: Record<Rollup, string> = {
  alpha: "alphaTrimmedFilePath",
  beta: "betaTrimmedFilePath",
  public: "publicTrimmedFilePath",
  untrimmed: "untrimmedFilePath",
};

/** Where API Extractor looks for its config in a project folder, in order. */
const CONFIG_LOCATIONS = ["config/api-extractor.json", "api-extractor.json"];

type Json = Record<string, unknown>;

function isObject(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function merge(base: Json, over: Json): Json {
  const out: Json = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const current = out[key];
    out[key] =
      isObject(current) && isObject(value) ? merge(current, value) : value;
  }
  return out;
}

function readJsonc(file: string): Json {
  const errors: ParseError[] = [];
  const value: unknown = parse(readFileSync(file, "utf8"), errors, {
    allowTrailingComma: true,
  });
  if (errors.length > 0 || !isObject(value)) {
    throw new Error(`${file} is not valid JSON.`);
  }
  return value;
}

/** A config file with its `extends` chain applied, parents first. */
function loadConfig(file: string, seen: readonly string[] = []): Json {
  if (seen.includes(file)) {
    throw new Error(`${file} extends itself through ${seen.join(" → ")}.`);
  }
  const config = readJsonc(file);
  const parent = config["extends"];
  if (typeof parent !== "string") return config;
  const base =
    parent.startsWith(".") || isAbsolute(parent)
      ? resolve(dirname(file), parent)
      : createRequire(file).resolve(parent);
  return merge(loadConfig(base, [...seen, file]), config);
}

export type RollupLookup =
  | { readonly found: true; readonly file: string; readonly config: string }
  | { readonly found: false; readonly reason: string };

/**
 * The absolute path of a package's declaration rollup for a release tag, as
 * its API Extractor config says it will be written. Everything API Extractor
 * allows in that path is supported: `extends`, and the <projectFolder>,
 * <packageName> and <unscopedPackageName> tokens.
 */
export function rollupPath(
  root: string,
  pkg: WorkspacePackage,
  rollup: Rollup,
  configFile: string | undefined,
): RollupLookup {
  const packageDir = resolve(root, pkg.dir);
  const candidates = configFile === undefined ? CONFIG_LOCATIONS : [configFile];
  const found = candidates
    .map((c) => join(packageDir, c))
    .find((c) => existsSync(c));
  if (found === undefined) {
    return {
      found: false,
      reason: `${pkg.name} has no API Extractor config (looked for ${candidates.join(", ")} in ${pkg.dir}).`,
    };
  }
  let config: Json;
  try {
    config = loadConfig(found);
  } catch (error) {
    return {
      found: false,
      reason: `${pkg.name}'s API Extractor config cannot be read: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  const dts = config["dtsRollup"];
  const key = ROLLUP_KEY[rollup];
  const value = isObject(dts) && dts["enabled"] === true ? dts[key] : undefined;
  if (typeof value !== "string" || value === "") {
    return {
      found: false,
      reason: `${pkg.name}'s API Extractor config does not write the ${rollup} rollup (dtsRollup.enabled and dtsRollup.${key} must be set).`,
    };
  }
  const configured = config["projectFolder"];
  const projectFolder =
    typeof configured !== "string" || configured.includes("<lookup>")
      ? packageDir
      : resolve(dirname(found), configured);
  const unscoped = pkg.name.replace(/^@[^/]+\//, "");
  const path = value
    .replaceAll("<projectFolder>", projectFolder)
    .replaceAll("<packageName>", pkg.name)
    .replaceAll("<unscopedPackageName>", unscoped);
  return { found: true, file: resolve(projectFolder, path), config: found };
}
