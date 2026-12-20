---
"mike-north-tools": minor
---

Add `mntools release check-first-stable`, which fails when a change would take a workspace package from 0.x to 1.0 or later: a package whose version crosses 1.0 against the base, a new package that starts at 1.0, or a changeset with a `major` bump on a 0.x package. `--allow <package>` lets a named package go stable on purpose.
