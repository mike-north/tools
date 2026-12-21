---
name: cli-command-design
description: Use when adding, renaming or reshaping a mntools command, or choosing its verb, noun, arguments, flags or output; also when turning an existing script into a command.
---

# Designing mntools commands

A command's name, arguments and flags are its API. Agents pick commands from top-level `--help`, so the name and `useWhen` text decide whether the right command gets used.

## Process

1. **State the outcome.** Write one sentence for the state of the world after the command succeeds, in the user's terms. "Every workspace package exists on npm." "Each package trusts this repo's release workflow to publish it." Not what the command runs ("publishes a placeholder", "calls npm trust").
2. **Split by outcome.** One sentence with "and" between two outcomes is two commands. A flag that adds a second outcome is a sign of the same thing.
3. **Find the scope noun.** Name the system or object the outcome is about (`npm`, `skills`, `workflow`). Group commands under it as `<noun> <verb>`, matching the target system's own vocabulary where it has one (npm calls it "trust" and "trusted publisher").
4. **Pick the verb from the outcome** (table below).
5. **Find the parameters.** List every value that is specific to this repo or this run. Each becomes an argument or option with a default detected from the project.
6. **Imagine the second case.** A different repo, a different workflow file, a second config of the same kind, a package that is half done. The shape must handle it without a new command.
7. **Say it in plain sentences.** Write two or three sentences for what you want to happen when the command runs, as you would say them to a colleague ("Make sure every package in this monorepo is on npm. Make sure each one trusts our release workflow to publish it."). Then write the proposed invocation for each, and read it back as a sentence. Every noun, verb and flag in the invocation should map to a word or clause in the sentence, and every clause should map to part of the invocation. Rename or reshape where the two drift: an unmapped flag, a sentence clause with no flag, a verb the sentence never uses, or a command that needs two sentences.
8. **Write `useWhen`, `summary` and two examples** before the implementation. If they are hard to write, the name or the scope is wrong.

## Verbs

| Verb              | Means                                                                                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ensure`          | Make a desired state hold. Idempotent. Creates or updates what is missing or wrong; leaves the rest.                                                                                                                                 |
| `add` / `remove`  | Add or remove one member of a collection that can hold several. `add` is idempotent for an identical member.                                                                                                                         |
| `bootstrap`       | Create the initial state of something that is empty or missing, once, so normal workflows can take over (the 0.0.0 placeholder of a package not on npm, a first config). Implies a minimal initial state; skips what already exists. |
| `list` / `show`   | Read only. `list` for a collection, `show` for one item.                                                                                                                                                                             |
| `check` / `audit` | Read only. Compare actual against expected; exit non-zero when they differ. `audit` scans many items for problems.                                                                                                                   |
| `sync`            | Make a target match a source of truth, including removals.                                                                                                                                                                           |
| `init`            | Create project files for a new setup in the current repo.                                                                                                                                                                            |

Avoid verbs that do not say what changes: `setup`, `enable`, `configure`, `manage`, `handle`, `process`, `run`, `do`, `fix` (unless the fix is specific). Avoid verbs that name the mechanism (`publish` for a command whose outcome is "the name is reserved") or a feeling about the act (`claim`). Use `enable` / `disable` only for a true on/off switch with no other state.

## Nouns and names

- Kebab case, lowercase, no abbreviations a newcomer would have to guess.
- No tool or package manager in the name unless the command is about that tool. A command that only runs `npm` is not `pnpm-*`.
- No repo-specific words in a command that should work in any repo.
- Plural targets are positional arguments. Selecting everything is a named option (`--all`), so a command run with no arguments never silently means "everything". An idempotent command skips what is already done, so `--all` also covers "everything missing".
- Commands in one group take the same flag for the same idea (`--all`, `--dry-run`, `--repository`, `--workflow`). Before adding a flag, look at the sibling commands for one that already means it.

## Arguments and flags

- Positionals are the objects acted on. Options are how.
- Every repo-specific value is an option with a detected default: `--repository` (from package.json `repository` or the git remote), `--workflow` (default the conventional file, overridable), `--environment`, `--registry`.
- Prefer a valued option over a boolean when there could be more than two answers: `--provider github`, not `--github`.
- Repeatable options for things that can be several: `--workflow release.yml --workflow canary.yml`.
- Booleans are positive and named for what they add: `--transient`, `--dry-run`. No `--no-x` as the primary spelling.
- A flag never switches the command to a different outcome. That is a second command.
- Every command that writes outside the repo or to a registry has `--dry-run`, which prints what would change.
- Destructive steps (revoke, delete, overwrite) need an explicit option or command; they are never a side effect of `ensure` or `add`.

## Behavior and output

- Idempotent: a rerun reports each item as already done, created, updated or failed.
- `run` returns per-item results as data, so `--format json|toon` is useful to agents; `render` is for people.
- Exit codes: 0 when the outcome holds, 1 when it does not or an item failed, 2 for usage or runtime errors.
- Interactive steps (2FA, browser prompts) own the terminal while they run; the command holds no stdin reader at the same time.

## Checklist

- [ ] The invocation reads back as the plain sentences, with nothing left over on either side.
- [ ] The name reads as the outcome to someone who never saw the original script.
- [ ] Nothing about this repo is hard-coded; each such value has an option and a detected default.
- [ ] The second case works: another repo, another workflow name, a second config of the same kind.
- [ ] Rerunning is safe and says what was already done.
- [ ] `useWhen` starts with "Use when" and names the situation, not the mechanism.
- [ ] Examples cover the default run and at least one override.

## Supplemental resources

| Resource path                                                              | Loading condition                                                                                                |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| [resources/npm-publishing-example.md](resources/npm-publishing-example.md) | Load when designing npm registry commands, or when you want a worked example of renaming a script into commands. |
