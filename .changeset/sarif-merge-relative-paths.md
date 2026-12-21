---
"mike-north-tools": patch
---

`sarif merge` no longer silently puts per-package findings at the repo root. A report outside the root with relative paths and no base now produces a warning, and `--relative-to report` resolves such paths against the folder holding each report. `sarif merge --help` points to `sarif monorepo-merge`.
