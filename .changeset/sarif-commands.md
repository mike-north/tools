---
"mike-north-tools": minor
---

Add `mntools sarif merge` (merges SARIF reports from any tool, or ESLint JSON reports, into one file with paths relative to the repo root) and `mntools sarif monorepo-merge` (runs a script such as `check:eslint` in every workspace package, merges the reports it writes, keeps the script's exit status, and writes nothing if any package's report is missing).
