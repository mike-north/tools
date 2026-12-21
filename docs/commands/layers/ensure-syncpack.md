# `mntools layers ensure-syncpack`

Make syncpack ban dependencies on the same layer or a higher one. Use when a workspace declares package layers and syncpack lint should enforce them, after adding a package or changing the layers file.

_Added in mntools 0.3.0._

Writes into the syncpack config one banned-dependency version group per layer, so `syncpack lint` reports any dependency from a package to its own layer or a higher one. Groups are labeled "package-layers:" and replaced on every run; other groups are kept, and the generated ones go first because syncpack applies the first group that matches. Package names are listed in full, so rerun it when packages are added or the layers file changes. Edits a JSON syncpack config (.syncpackrc.json or .syncpackrc, created if there is none). Do not run `syncpack fix` over banned groups blindly: it deletes the banned dependency from package.json. Exits 0 when the config already holds the groups (or was updated), 1 with --dry-run when it would change, 2 on a usage error.

The layers file lists layers lowest first, each with package-name globs:

layers:

- name: foundation
  packages: ["@acme/types", "@acme/util-*"]
- name: app
  packages: ["@acme/app-*"]

A package may depend only on packages in a lower layer. Depending on its own layer is not allowed: if a package needs a sibling, the sibling belongs in a lower layer, which makes a new layer. A layer never has to depend on the one below it. Globs match package names with path.matchesGlob, so "_" does not cross the "/" of a scope: use "@scope/_" or "**". A package must match only one layer.

## Usage

```sh
mntools layers ensure-syncpack [options]
```

## Options

- `--file <file>`: File that declares the layers, relative to the workspace root (default: ".package-layers.yml")
- `--syncpack-config <syncpackConfig>`: Syncpack JSON config to edit. Default: .syncpackrc.json or .syncpackrc, created if neither exists
- `--dry-run`: Report what would change; write nothing (default: false)

## Examples

Updates the syncpack config so it bans upward and sideways dependencies for the layers in .package-layers.yml.

```sh
mntools layers ensure-syncpack
```

Reports whether config/syncpack.json is out of date, writing nothing.

```sh
mntools layers ensure-syncpack --dry-run --syncpack-config config/syncpack.json
```
