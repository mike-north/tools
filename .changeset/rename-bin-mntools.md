---
"mike-north-tools": minor
---

Rename the installed command from `mike-north-tools` to `mntools`. The npm package is still `mike-north-tools`, so `npm install -g mike-north-tools` and `npx mike-north-tools skill-audit` keep working (a package with one bin runs it whatever its name). The old `mike-north-tools` bin is not kept as an alias. Global installs hand off to a project's local copy only when that copy also ships the `mntools` bin.
