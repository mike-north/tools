# `mntools sarif monorepo-merge`

Run a script in every package and merge its reports as SARIF. Use when a monorepo's packages each lint or scan with their own script (such as check:eslint) and one complete SARIF file is wanted, for example for a single GitHub Code Scanning upload, while the script's pass or fail status is kept.

_Added in mntools 0.3.0._

Runs the script in every workspace package that defines it (the workspace root only in a repo that is not a workspace, since a root script usually fans out to the packages), with the package manager the repo uses (from package.json packageManager or the lockfile, or --package-manager). Each run is told where to write its report: the script arguments are --script-arg, and %report% stands for that package's report path (default: ESLint's --format=json-with-metadata --output-file=%report%). The reports, SARIF or ESLint JSON, are merged as `sarif merge` does, with paths relative to the workspace root (a relative path in a package's report is relative to that package). A script that fails does not stop the others; its status is kept and the command exits with 1. If any package wrote no report, nothing is written, an older output file is removed, and the command exits 1. Exits 0 when every script passed and the file was written, 2 on a usage error.

## Usage

```sh
mntools sarif monorepo-merge [options]
```

## Options

- `--script <script>`: package.json script to run in each package that has it (default: "check:eslint")
- `--script-arg <scriptArg...>`: Argument passed to the script; repeat for several. %report% becomes the path the package must write its report to (default: ["--format=json-with-metadata","--output-file=%report%"])
- `--output <output>`: File to write, relative to the current folder (default: "merged.sarif")
- `--package-manager <pnpm|npm|yarn|bun>`: Package manager that runs the script. Default: from package.json packageManager or the lockfile

## Examples

Runs check:eslint in every package that has it, writes the combined ESLint findings to .sarif/eslint.sarif, and exits 1 if any lint run failed.

```sh
mntools sarif monorepo-merge --output .sarif/eslint.sarif
```

Runs npm run scan --sarif-out=<report> in each package with a scan script and merges the SARIF files they write.

```sh
mntools sarif monorepo-merge --script scan --script-arg --sarif-out=%report% --package-manager npm
```
