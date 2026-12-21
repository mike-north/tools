# `mntools layers check`

Check that no package depends on its own layer or a higher one. Use when a workspace is split into layers (low-level packages below higher-level ones) and a new or changed dependency must not point sideways or up, in CI, a git hook, or after editing a package.json.

_Added in mntools 0.3.0._

Reads the layers from .package-layers.yml and the dependencies each workspace package declares in its package.json (dependencies, devDependencies, peerDependencies, optionalDependencies), and reports every dependency on a package in the same layer or a higher one. Packages in no layer also fail, so a new package cannot escape the rules. Private packages count; the workspace root does not. Read only; it works without syncpack. Exits 0 when every dependency points to a lower layer, 1 when one does not, 2 on a usage error.

The layers file lists layers lowest first, each with package-name globs:

layers:

- name: foundation
  packages: ["@acme/types", "@acme/util-*"]
- name: app
  packages: ["@acme/app-*"]

A package may depend only on packages in a lower layer. Depending on its own layer is not allowed: if a package needs a sibling, the sibling belongs in a lower layer, which makes a new layer. A layer never has to depend on the one below it. Globs match package names with path.matchesGlob, so "_" does not cross the "/" of a scope: use "@scope/_" or "**". A package must match only one layer.

## Usage

```sh
mntools layers check [options]
```

## Options

- `--file <file>`: File that declares the layers, relative to the workspace root (default: ".package-layers.yml")
- `--allow-unlayered`: Report packages in no layer without failing. By default each one fails the check (default: false)

## Examples

Checks every workspace package against the layers in .package-layers.yml.

```sh
mntools layers check
```

Uses another layers file, tolerates packages in no layer, and prints JSON.

```sh
mntools layers check --file docs/layers.yml --allow-unlayered --format json
```
