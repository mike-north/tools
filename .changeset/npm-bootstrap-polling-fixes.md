---
"mike-north-tools": patch
---

`mntools npm bootstrap` stops polling the registry when a later publish fails, so the process exits. Registry lookups use plain `npm`, run a few at a time, and a failed lookup counts as "not visible yet". Background polls no longer print into npm's prompts, and the no-terminal `--wait-minutes` counts from the first publish.
