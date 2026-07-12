# Aarast transient OTP transport

This fork is pinned from OpenWA `v0.8.16` for a temporary, risk-accepted Aarast
MVP transport. It is not a general messaging integration and it does not make
the unofficial WhatsApp channel equivalent to Meta Cloud API.

## Private machine role

Create a dedicated API key with role `transient_sender` and an
`allowedSessions` list containing only the OTP session. The role is deliberately
non-hierarchical: it may call only these two routes for its allowed session:

- `GET /api/sessions/:id/otp-readiness`
- `POST /api/sessions/:sessionId/messages/send-transient-text`

It cannot list sessions, read message history, use normal send endpoints, open
WebSocket connections, or invoke MCP/agent tools. The send DTO accepts only an
individual `phone@c.us` recipient and 1–512 characters of text; groups,
broadcasts, mentions, media, and redirects are outside the contract.

## Persistence boundary

Transient sends require the engine's explicit `sendTransientTextMessage`
capability; there is no fallback to the ordinary sender. They do not create a
message row or failure row and do not invoke plugins, hooks, webhooks, typing,
or socket fan-out. The whatsapp-web.js implementation resolves a migrated
`@c.us` recipient to its live `@lid` only for the duration of the call: it does
not populate the ordinary recipient cache or `lid_mappings` table.

A short-lived in-memory HMAC registry consumes the matching outbound engine
echo before ordinary persistence/event handling. Its fingerprint is scoped by
session and exact message text rather than recipient ID, because WhatsApp may
rewrite the echo target from `@c.us` to `@lid`. Multiple matching claims are
counted independently. The registry stores no raw recipient or message body.

`otp-readiness` fails closed unless the linked live engine exposes the dedicated
capability. A new engine adapter must implement and privacy-test this capability
before it can carry Aarast OTP traffic.

The registry is intentionally process-local. Run one OpenWA replica for the
single OTP session. Do not scale this transport horizontally without replacing
the registry with an atomic shared reservation design and repeating the full
privacy proof.

## Required runtime controls

- Build this exact reviewed source; never deploy `latest` or an unrelated image.
- Set a strong `API_MASTER_KEY` and `API_KEY_PEPPER` from a secret store before
  the first boot. Changing the pepper requires rotating every API key.
- Keep OpenWA private; expose an operator-only loopback or protected QR path.
- Disable plugins, webhooks, inbound automation, and unused Redis integration.
- Use a dedicated disposable WhatsApp number and protected session volume.
- Require `otp-readiness.ready=true` before Aarast accepts OTP traffic.
- Stop on any account warning/ban, relink loop, plaintext leak, or elevated
  delivery failure.

Successful real-message acceptance still requires a QR-linked dedicated number
and the live leak checks documented in Aarast
`docs/deployment/OPENWA_OTP_MVP.md`.
