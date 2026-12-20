import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export interface PackageInfo {
  readonly name: string;
  readonly version: string;
  /** Directory holding package.json. */
  readonly dir: string;
}

/** Reads this package's package.json. Works from src/ and from dist/. */
export function readPackageInfo(): PackageInfo {
  const url = new URL("../package.json", import.meta.url);
  const json = JSON.parse(readFileSync(url, "utf8")) as {
    name: string;
    version: string;
  };
  return {
    name: json.name,
    version: json.version,
    dir: dirname(fileURLToPath(url)),
  };
}
