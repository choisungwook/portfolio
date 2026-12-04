---
type: Decision
title: The page signs; the backends only forward to an IP or localhost
description: SigV4 lives in lib.js so both backends are identical byte forwarders that trust the emulator's per-run CA.
tags: [architecture, security]
generated: { by: claude-code/claude-opus-5-5, at: 2026-12-04T11:00:00Z }
sources:
  - id: emulator
    resource: https://docs.aws.amazon.com/emulator/latest/userguide/point-sdk-to-emulator.html
    title: Pointing your AWS SDK at AWS Emulator
---

## 결정

`lib.js` signs every request with SigV4 using WebCrypto, and the page sends the signed request through `emulator_send` (desktop) or `/api/send` (web). Those forward to `https://<host>:<port>` from Settings, where the host must be an IP literal or `localhost` and never a hostname, verifying the server against `~/.aws/emulator/<port>/ca.pem` only. Neither backend disables certificate checks.

## 이유

- A browser cannot call the emulator directly: it is HTTPS with a self-signed CA, it rejects unsigned requests, and it does not answer CORS. Something local has to sit between them.
- Signing in one place means the node server and the Rust commands stay about fifty lines each and cannot drift. The signer is tested against the SigV4 test-suite vectors.
- The emulator generates a new CA and new keys on every start and deletes them on a clean stop[^emulator], so the backends read the files per request. Trusting that CA alone is narrower than turning verification off.
- Refusing hostnames means a typo or a pasted URL cannot send the keys to a machine found through DNS, and the CA pin means a wrong IP fails the TLS check instead of receiving traffic. The web server also refuses foreign Host headers (DNS rebinding) and requests without the `x-akbun-console` header (cross-site forms), because `/api/identity` returns the emulator's secret key.
