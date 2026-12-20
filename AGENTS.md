# Agent guide for mike-north/tools

## What this repo is for

`mike-north-tools` (bin: `mntools`) replaces hard-coded, repo-specific scripts with reusable commands that work across many projects. A command earns its place by working beyond the narrowest case anyone can imagine today.

- Design from the problem, not from an existing script. When a command starts from one of Mike's scripts or skills, work out what outcome the script was after, then design a command with the right semantics for that outcome. Do not port the script line by line.
- Parameterize every repo-specific value: repository, workflow file, branch, registry, paths, package names. Detect a sensible default from the project (package.json, git remote, workspace config) and accept an option that overrides it.
- Support the second case. If a thing can exist more than once (trusted publishers, workflows, registries, packages), the command adds one without assuming it is the only one, and it never removes others unless asked.
- No assumptions about the package manager, CI provider or repo layout beyond what the command reads from the project.
- Commands are idempotent. Running one again when the outcome already holds changes nothing and says so.

## What belongs here

Before building anything, decide where it lives.

| It is...                                                                                                                                     | It belongs in                                                            |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| A reusable command that replaces a repo-specific script and works from a terminal or from CI                                                 | `mike-north/tools` (here)                                                |
| A thin wrapper that calls a tools command in GitHub Actions, or pure CI/runner setup that must run before the CLI exists (like `setup-node`) | `mike-north/actions`                                                     |
| Generating files that the target repo then owns (a new package, a test work area)                                                            | Scaffolding: a generator or template, not a command that runs repeatedly |
| Knowledge or a procedure for agents, with no code to run                                                                                     | A skill                                                                  |

Checks:

- **Makes no sense to run locally?** If it only makes sense inside a CI job, it is purely an actions concern. If it also works from a terminal, it is a tools command, and the action is at most a wrapper around it.
- **Needs the CLI to already be installed?** If the thing must run before the CLI can exist, such as installing Node, pnpm or the CLI itself, it is not a tools command. It is an action.
- **Consumers use it by reference?** If repos use it with `uses: owner/repo/name@ref` rather than by running a command, it is an action.
- **Idempotent, and meaningful on every run?** A command can be rerun and reports whether anything changed. Generated files that the repo edits afterwards are scaffolding; rerunning would overwrite the owner's changes.
- **Only meaningful in one repo?** Keep it in that repo's own scripts.

Worked example: `setup-ts-monorepo` was moved into tools as an Nx generator. It sets up the CI environment for a TypeScript monorepo and consumers use it by reference, like `setup-node`, so it belongs in `mike-north/actions`.

## Designing a command

Read the `cli-command-design` skill (`.claude/skills/cli-command-design/SKILL.md`) before adding, renaming or reshaping a command, its arguments or its flags.

## Repo conventions

The README's "Command conventions" section covers `defineCommand`, `useWhen`, examples, `--skill`, output formats and `pnpm check`.
