# `mike-north-tools standards check`

Check a project against shared standards. Use when checking a repository for drift from the shared project standards, locally or in CI.

Checks the project against shared standards without changing it. Run from the project root or pass --root. Exits 0 when no errors are found, 1 when findings include errors, and 2 on usage or runtime errors.

## Usage

```sh
mike-north-tools standards check [options]
```

## Options

- `--root <root>`: Project root (defaults to the current directory)

## Extra output formats

- `--format sarif`: SARIF 2.1.0 log for code scanning.

## Examples

Checks the current repository and prints findings.

```sh
mike-north-tools standards check
```

Checks another project and prints a SARIF log.

```sh
mike-north-tools standards check --root ../project --format sarif
```
