# `mike-north-tools npm bootstrap`

Make sure workspace packages exist on npm. Use when a new public package in the monorepo has never been published and needs its name on the npm registry before trusted publishing or the first release, or to check which packages are still missing.

Publishes a placeholder (0.0.0-development.0) for each named package, or with --all-missing-packages for each public workspace package, that is not on npm yet, so later releases, and trusted publishing, can use the name. Packages already on npm are skipped. Waits until the registry serves a real version; the 0.0.0-stage stub the registry creates at the start of a first publish does not count. Logs in to npm in the browser if needed. npm runs attached to the terminal, so its browser login and 2FA prompts work. Safe to re-run. Exits 0 when every package is on npm, 1 when one is not (with --dry-run, when one would be created), 2 on a usage error.

## Usage

```sh
mike-north-tools npm bootstrap [packages...] [options]
```

## Arguments

- `[packages...]`: Names of the packages to act on. Put them before options that take several values (default: [])

## Options

- `--all-missing-packages`: Bootstrap every public workspace package that is not on npm yet. Without it, name the packages (default: false)
- `--tag <tag>`: Dist-tag for the placeholder, so the latest tag is left to real releases (default: "development")
- `--dry-run`: Report what would be published; publish nothing (default: false)
- `--wait-minutes <waitMinutes>`: Without a terminal to ask on, how long to wait for a new package to appear before failing (default: 10)

## Examples

Publishes a placeholder for every public workspace package that is not on npm yet.

```sh
mike-north-tools npm bootstrap --all-missing-packages
```

Lists which public workspace packages are on npm and which would be created, publishing nothing.

```sh
mike-north-tools npm bootstrap --all-missing-packages --dry-run
```

Publishes a placeholder for @scope/new-lib only, under the next dist-tag.

```sh
mike-north-tools npm bootstrap @scope/new-lib --tag next
```
