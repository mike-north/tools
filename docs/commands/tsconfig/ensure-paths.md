# `mntools tsconfig ensure-paths`

Make each package's tsconfig resolve its workspace dependencies to their declaration rollup. Use when TypeScript packages in a monorepo should type-check against the alpha (or beta, public) declaration rollup of the workspace packages they depend on, after adding a dependency between workspace packages or changing an API Extractor config.

_Added in mntools 0.3.0._

For each workspace package with a tsconfig, sets compilerOptions.paths so every workspace package it declares as a dependency (dependencies, devDependencies, peerDependencies, optionalDependencies) maps to that package's declaration rollup for the chosen release tag. The rollup path comes from the dependency's own API Extractor config (dtsRollup, with extends and <projectFolder>, <packageName>, <unscopedPackageName> resolved), so it is wherever API Extractor writes it. Only declared dependencies get a path, so a package cannot import a workspace package it does not depend on, and a package never gets a path for itself. Comments in the tsconfig are kept. Entries keyed by anything other than a workspace package name are never touched. A path for a workspace package the package does not declare is reported as undeclared and removed only with --prune. A dependency with no rollup configured is an error, never a guess, unless --skip-without-rollup. paths are written relative to compilerOptions.baseUrl when the tsconfig sets one. A tsconfig that is not valid JSON is reported and left unchanged. The paths object may be reformatted (tabs or two spaces, as the file uses). Exits 0 when every path holds (or was written), 1 when one is wrong, missing, undeclared or an error (with --dry-run, when a write would be needed), 2 on a usage error.

## Usage

```sh
mntools tsconfig ensure-paths [options]
```

## Options

- `--tsconfig <tsconfig>`: tsconfig file to edit in each package, relative to the package. Packages without it are skipped (default: "tsconfig.json")
- `--rollup <alpha|beta|public|untrimmed>`: Which declaration rollup to point at, as API Extractor names them: alpha, beta, public or untrimmed (default: "alpha")
- `--api-extractor-config <apiExtractorConfig>`: API Extractor config file, relative to each package. Default: config/api-extractor.json, then api-extractor.json
- `--skip-without-rollup`: Skip a dependency whose API Extractor config writes no such rollup (a private app or test package) instead of failing (default: false)
- `--prune`: Also remove paths for workspace packages the package does not declare as dependencies (default: false)
- `--dry-run`: Report what would change; write nothing (default: false)

## Examples

Points every package's tsconfig paths at the alpha rollups of the workspace packages it depends on.

```sh
mntools tsconfig ensure-paths
```

Reports which paths in each tsconfig.build.json would change to the public rollups, writing nothing.

```sh
mntools tsconfig ensure-paths --rollup public --tsconfig tsconfig.build.json --dry-run
```

Also removes paths for workspace packages a package no longer depends on.

```sh
mntools tsconfig ensure-paths --prune
```
