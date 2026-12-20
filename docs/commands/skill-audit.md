# `mike-north-tools skill-audit`

Scan a skills folder for secrets before it is committed. Use when adding or editing agent skills (.claude/skills or similar), before committing or publishing them, or in a pre-commit hook or CI job that guards a skills folder.

Scans every file under a skills folder (default .claude/skills) for secrets, with rules from mazen160/secrets-patterns-db fetched at a pinned commit and cached per user, never written to the repo. Findings name the file, line and rule, never the matched text. Binary files, files over 512 KB, .git and node_modules are skipped. With --transient, also asks a model to flag task lists, dated status and other transient wording in the Markdown; those are warnings only. Exits 0 when clean, 1 when a possible secret is found, 2 on a usage or runtime error, including when the rules cannot be fetched.

## Usage

```sh
mike-north-tools skill-audit [path] [options]
```

## Arguments

- `[path]`: Folder to audit. If it does not exist, the audit passes. (default: ".claude/skills")

## Options

- `--patterns-ref <patternsRef>`: Commit of mazen160/secrets-patterns-db to fetch the rules from (default: "24984df1a3f78475132ed183cebce4452b601161")
- `--patterns-file <patternsFile>`: Local rules-stable.yml to use instead of fetching (offline, tests)
- `--min-confidence <low|medium|high>`: Lowest rule confidence to use (default: "high")
- `--transient`: Also warn about transient content in skill Markdown, using a model. Sends skill text to the Anthropic API; needs ANTHROPIC_API_KEY (default: false)
- `--transient-model <transientModel>`: Model for the transient check (default: "claude-haiku-5-5")

## Extra output formats

- `--format github`: GitHub Actions workflow annotations. The default when GITHUB_ACTIONS is true.

## Examples

Scans .claude/skills with the high-confidence rules at the pinned commit.

```sh
mike-north-tools skill-audit
```

Scans ./skills with medium- and high-confidence rules and prints JSON.

```sh
mike-north-tools skill-audit skills --min-confidence medium --format json
```

Also flags transient content with a model, and prints GitHub workflow annotations.

```sh
mike-north-tools skill-audit --transient --format github
```
