---
"mike-north-tools": patch
"@mike-north-tools/cli": minor
---

Plainer errors and help. A missing required argument now says `reports: required, but not given` and points to `--help`, instead of dumping a raw validation error. `mntools --help | head` no longer crashes with an EPIPE stack trace. `--format` help now says which format is the default here and for whom, and `--skill` output explains TOON. Top-level help gains a "Start here" list (`startHere` option on `createCli`). Commands can declare `since`, which the README table and command pages show.
