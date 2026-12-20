---
"mike-north-tools": minor
---

Add an Nx generator, `nx g mike-north-tools:ts-monorepo-ci`, that writes a local GitHub Action (pnpm, Node.js, Nx cache, install) into a workspace, with a `.generated.json` record of the generator and version. `mike-north-tools` now declares `generators` in its package.json so Nx finds it.
