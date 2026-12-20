# Worked example: npm package bootstrap and trusted publishing

A repo script published placeholder versions for new packages and registered the repo's release workflow as their npm trusted publisher. The naming went through several wrong turns before landing.

## Rejected names

| Name                                    | Problem                                                                                                                                      |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm setup-npm`                        | Names a package manager the script never uses. "Setup" does not say what changes. Two outcomes under one name.                               |
| `npm claim`                             | Names the act, not the outcome. Still covers two outcomes.                                                                                   |
| `npm claim --enable-trusted-publishing` | A flag that adds a second outcome. "Enable" implies one on/off switch, but a package can have more than one trusted publisher configuration. |
| hard-coded `release.yml`                | Works only for repos whose workflow has that name.                                                                                           |

## The two outcomes

1. Every public workspace package exists on the registry, so later releases can publish it. Packages already on the registry are skipped.
2. Each package has a trusted publisher matching a chosen CI workflow. Other publishers are left alone.

## Sentence check

- "Publish a placeholder for every workspace package that isn't on npm yet." maps to `npm bootstrap [package...]`.
- "Make sure each package trusts this repo's release workflow to publish it." maps to `npm trust ensure --workflow release.yml`.

Mike's own example of the check:

> "I want to claim packages for anything new (and public) that's not published in the monorepo."

```sh
mntools npm bootstrap --all
```

Every clause maps to the invocation: "anything new and public that's not published" is `--all` (bootstrap skips what is already on npm), and "in the monorepo" is the default scope. The scope is a named option, not an empty argument list that silently means "all".

The earlier `npm claim --enable-trusted-publishing` failed this check: it needed one command to say both sentences, and "enable" matched no word in either.

## Resulting shape

```sh
# Outcome 1: publish an initial placeholder for workspace packages not on npm yet
mntools npm bootstrap [package...] [--all] [--tag development] [--dry-run]

# Outcome 2: make sure each package trusts the given workflow to publish it
mntools npm trust ensure [package...] [--all] \
  [--provider github] [--repository owner/name] [--workflow release.yml] \
  [--environment name] [--dry-run]
```

- Packages are named as arguments, or selected with `--all` (every public workspace package) in both commands. Idempotent commands skip what is already done, so `bootstrap --all` only publishes what is missing.
- `bootstrap` publishes one package at a time, because npm needs the terminal for 2FA, and watches the registry for each package from the moment it is published, so the wait overlaps with later publishes.
- `--repository` defaults to package.json `repository`, then the git remote. `--workflow` defaults to `release.yml` and is overridable.
- `trust ensure` compares on provider, repository, workflow and environment. A matching configuration counts as done; a different one is left in place and the new one is added beside it. Removing a configuration is its own command (`npm trust remove`).
- Both commands report each package as already done, created or failed, and exit 1 if any failed.
