# `mntools release check-first-stable`

Check that no package goes from 0.x to 1.0 by accident. Use when a pull request, version PR or release could move a package out of 0.x, such as a changeset with a major bump, and in CI before anything is published. Not for versions that are already stable.

_Added in mntools 0.2.0._

Compares each public workspace package's version with the base (the commit where this branch left the repository's default branch, or --base) and fails when a package goes from 0.x to 1.0 or later, or a new package starts at 1.0 or later. Also reads .changeset/*.md and fails when a changeset asks for a major bump on a package still on 0.x, since versioning it would produce 1.0.0. A package named with --allow may go stable. Reads git history, so in CI check out with fetch-depth: 0. Changesets `fixed`, `linked` and `ignore` groups are not read, so a major bump that drags a group of 0.x packages to 1.0.0 is only caught in the version PR, by the version comparison. After a merge, pass the commit before the push as --base, since the branch point of the default branch is itself. Exits 0 when no unallowed package goes stable, 1 when one does, 2 on a usage error.

## Usage

```sh
mntools release check-first-stable [options]
```

## Options

- `--allow <allow...>`: A package that may go stable in this change; repeat for several (default: [])
- `--base <base>`: Git ref or commit to compare against. Default: the repository's default branch (origin/HEAD, else origin/main or main)

## Extra output formats

- `--format github`: GitHub Actions workflow annotations. The default when GITHUB_ACTIONS is true.

## Examples

Fails if this branch takes any workspace package from 0.x to 1.0 or later, or has a major changeset for a 0.x package.

```sh
mntools release check-first-stable
```

Compares against origin/release and lets @scope/core go stable.

```sh
mntools release check-first-stable --base origin/release --allow @scope/core
```
