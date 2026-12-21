# `mntools npm trust ensure`

Make sure packages trust a CI workflow to publish them. Use when setting up npm trusted publishing for a package, adding a second publishing workflow, or checking that packages trust the workflow that releases them.

_Added in mntools 0.2.0._

For each named package (or every public workspace package with --all) that is on npm, makes sure a trusted publisher exists for the given CI workflow (default release.yml) in the repository (default: from package.json repository), and verifies it with npm trust list. A matching configuration, with the same repository, workflow file and environment, counts as done; a different one is left in place and the new one is added beside it. Nothing is revoked. Packages not on npm yet are reported; run `npm bootstrap` first. Needs npm 11.15 or later; an older npm runs through npx npm@latest. Exits 0 when every package is trusted, 1 when one is not or failed, 2 on a usage error.

## Usage

```sh
mntools npm trust ensure [packages...] [options]
```

## Arguments

- `[packages...]`: Names of the packages to act on. Put them before options that take several values (default: [])

## Options

- `--all`: Act on every public workspace package. Without it, name the packages (default: false)
- `--provider <github>`: CI provider of the trusted publisher (default: "github")
- `--repository <repository>`: Repository (owner/name) to trust. Default: each package's package.json repository, then the workspace root's
- `--workflow <workflow...>`: Workflow file under .github/workflows that publishes; repeat for several, each gets its own trusted publisher (default: ["release.yml"])
- `--environment <environment>`: GitHub Actions environment the publishing job runs in
- `--dry-run`: Report what would be added; add nothing. Never logs in or prompts, so it needs an existing npm login (default: false)

## Examples

Makes every public workspace package trust this repository's release.yml workflow.

```sh
mntools npm trust ensure --all
```

Reports which packages already trust release.yml and which would get it, changing nothing.

```sh
mntools npm trust ensure --all --dry-run
```

Makes @scope/new-lib trust two workflows in acme/tools, both running in the npm environment.

```sh
mntools npm trust ensure @scope/new-lib --repository acme/tools --workflow release.yml canary.yml --environment npm
```
