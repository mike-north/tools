---
"mike-north-tools": minor
---

Add `mntools layers check` and `mntools layers ensure-syncpack`, which keep workspace packages depending only on lower layers declared in `.package-layers.yml`, and `mntools tsconfig ensure-paths`, which points each package's tsconfig `paths` at the declaration rollups (alpha by default) of the workspace packages it declares as dependencies.
