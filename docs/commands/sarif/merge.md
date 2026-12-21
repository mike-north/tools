# `mntools sarif merge`

Merge SARIF reports into one file with repo-relative paths. Use when several tools or jobs each wrote a SARIF report (or an ESLint JSON report) and one file is needed, for example for a single GitHub Code Scanning upload with paths that do not depend on the CI runner.

_Added in mntools 0.3.0._

Reads each report, which is a SARIF log from any tool or an ESLint JSON report (plain, or with metadata), and writes one SARIF 2.1.0 file. Runs of the same tool and analysis category (automationDetails.id) are combined, with rule metadata, artifacts and indexes merged and findings and invocations kept; runs whose rules live in tool extensions are kept apart; runs of different tools stay separate runs. Every file path is rewritten relative to the repository root (the workspace root found from the current folder, else the current folder, or --root); a relative path in a report is resolved against its uriBaseId when that is a file: URI, otherwise against that root (or, with --relative-to report, the folder holding that report; a warning says when a report outside the root has such paths), URI-encoded, and a path outside the root is an error. ESLint messages that are fatal and have no rule (parse errors) get the rule eslint/parse-error. If any report is missing or unreadable, nothing is written and an older output file is removed, so a partial analysis cannot be uploaded as a complete one. Exits 0 when the file was written, 2 on a usage error or missing report. To run a script in every monorepo package and merge what each writes, use `sarif monorepo-merge` instead.

## Usage

```sh
mntools sarif merge <reports...> [options]
```

## Arguments

- `<reports...>`: SARIF or ESLint JSON report files to merge. Put them before options that take a value (required)

## Options

- `--output <output>`: File to write, relative to the current folder (default: "merged.sarif")
- `--root <root>`: Folder that file paths are made relative to, and that relative paths in the reports are taken to be relative to. Default: the workspace root, else the current folder
- `--relative-to <root|report>`: What a relative path with no base in a report is relative to: the root, or the folder holding that report (for per-package reports written inside each package) (default: "root")

## Examples

Merges two SARIF reports into all.sarif, with paths relative to the workspace root.

```sh
mntools sarif merge a.sarif b.sarif --output all.sarif
```

Converts an ESLint JSON report, merges it with a CodeQL SARIF report, and makes paths relative to the current folder.

```sh
mntools sarif merge eslint-web.json codeql.sarif --root .
```

Merges per-package reports whose relative paths are relative to each package, so src/index.ts becomes packages/a/src/index.ts.

```sh
mntools sarif merge packages/a/eslint.sarif packages/b/eslint.sarif --relative-to report
```
