# `mike-north-tools doctor`

Show which copy of the CLI is running and how it was chosen. Use when a command behaves unlike its docs, when a project pins a different version, or to check whether an agent was detected and which output format is the default.

Reports the running version and install location, whether a global install handed off to a project's pinned copy, and whether an agent was detected (which makes TOON the default output format).

## Usage

```sh
mike-north-tools doctor
```

## Examples

Prints the report as text, or as TOON when an agent runs it.

```sh
mike-north-tools doctor
```

Prints the report as JSON.

```sh
mike-north-tools doctor --format json
```
