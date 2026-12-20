---
"mike-north-tools": minor
---

`mntools npm bootstrap` now watches the registry for each placeholder as soon as it is published, while the next one is still publishing, so the wait no longer adds up per package. Its selector is `--all`, the same as `npm trust ensure` (it replaces `--all-missing-packages`).
