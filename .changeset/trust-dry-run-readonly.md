---
"mike-north-tools": patch
---

Make `npm trust ensure --dry-run` strictly read-only and non-interactive: it never logs in, opens a browser or asks for 2FA, and fails fast with a clear message when it cannot read the trust state. npm calls now time out with a clear message instead of hanging.
