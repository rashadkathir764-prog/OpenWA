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
`@c.us` recipient directly first, with link previews and `sendSeen` disabled.
Only an explicit whatsapp-web.js `No LID for user` response enables one
time-bounded `@lid` resolution and retry. The fallback is call-local: it does
not populate the ordinary recipient cache or `lid_mappings` table.
This ordering is a release invariant: the first attempt is always the supplied
canonical phone `@c.us`; only that exact pre-send `No LID for user` failure may
enable one validated, distinct numeric `@lid` fallback. An undefined or
malformed result, timeout, protocol error, or any other ambiguous post-send
outcome is never retried.

Each session admits only one transient send at a time. A second concurrent
request returns `503` instead of waiting behind a possibly wedged Chromium
operation. The complete engine operation has a 10 second wall-clock deadline,
leaving headroom beneath Aarast's 15 second caller deadline; unavailable,
not-ready, busy, and timed-out transport states return `503` and never fall
back to the persistent message sender.

Because whatsapp-web.js calls cannot be cancelled at the Promise boundary, a
send timeout is delivery-uncertain. Its suppression claim is extended to a
bounded ten-minute HMAC-only tombstone (covering the observed six-minute ghost
tail and recovery headroom), so a late outbound echo cannot persist OTP text.
The extension adds no claim and stores no recipient or plaintext; it consumes
the existing bounded registry slot and expires automatically.

A short-lived in-memory HMAC registry consumes the matching outbound engine
echo before ordinary persistence/event handling. Its fingerprint is scoped by
session and exact message text rather than recipient ID, because WhatsApp may
rewrite the echo target from `@c.us` to `@lid`. Multiple matching claims are
counted independently. The registry stores no raw recipient or message body.

`waitUntilMsgSent` proves only that the WhatsApp Web send operation completed;
it is not proof that the recipient device received the code. After obtaining a
valid message id and timestamp, the transient adapter therefore waits within
the same ten-second deadline for WhatsApp ACK `delivered` or `read`. Only that
result returns `deliveryStatus: DELIVERED`. A `failed` ACK is a definitive
`REJECTED` response, while a server-sent-only result whose device ACK does not
arrive before the deadline returns `DELIVERY_UNCERTAIN` and is never retried
automatically. The bounded race bridge retains only message-id/status pairs in
memory while the request is active. A separate bounded 24-hour HMAC-only
message-id tombstone suppresses later delivery/read receipts after the request
has completed; neither tracker stores a recipient, message body, or plaintext
OTP. Transient ACKs therefore stay outside the ordinary log, hook, webhook,
database, and socket lifecycle.

Before entering the send path, the adapter resolves the phone WID through
WhatsApp's existence query and accepts only the same `@c.us` or a numeric
`@lid`. This prevents a fresh LID-migrated recipient from stalling on a local
`@c.us` model at server-sent ACK 1. Resolution never populates the ordinary
recipient cache or `LidMappingStore`. The only retry is a bounded migration
race: a server-confirmed `@c.us` must first fail explicitly with `No LID for
user`, then a second resolution must return a different valid `@lid`. No
post-send uncertain result is ever retried.

The adapter emits one fixed-vocabulary `transient_route_outcome` event per
resolution/send route attempt. `routeClass` is only `CANONICAL_LOOKUP`,
`CANONICAL_C_US`, `CANONICAL_LID`, or `REFRESHED_LID`, and `ackResult` is only
`DELIVERED`, `READ`, `FAILED`, `UNCONFIRMED`, or `NOT_OBSERVED`. The event never
includes the recipient, message text, OTP, message id, or raw WhatsApp error.
This is the supported production evidence for verifying canonical routing
without weakening the privacy boundary.

`otp-readiness` does not trust the stored session status or method presence. It
first requires both the durable row and the exact live engine generation to be
`READY`, with no stop or recovery in progress, then runs an asynchronous probe
through the live Chromium bridge with a 1.5 second engine deadline and a 2
second service-level safety bound (both below Aarast's 2.5 second readiness
caller). A restored whatsapp-web.js engine also has a bounded 30-second
post-`READY` stabilization window: readiness remains false and no OTP can send,
but the browser is not probed or destroyed while it completes post-authentication
synchronization. A legitimate initializing/stopping generation simply returns
`ready=false`; it is not killed. Any false probe result, error, or timeout also
returns `ready=false` and `transientText=false`. The readiness route is strictly
observational: it never kills Chromium, schedules reconnect, or deletes saved
authentication. If authenticated runtime reconciliation exceeds its deadline,
the engine becomes `FAILED` and is reaped while its LocalAuth profile remains
intact; re-pairing and profile deletion require an explicit operator action.
An actual transient send timeout is different: delivery is uncertain, so that
send path may force-reap the wedged browser while still preserving LocalAuth.
A new engine adapter must implement and privacy-test both the transient sender
and active probe before it can carry Aarast OTP traffic.

The registry is intentionally process-local. Run one OpenWA replica for the
single OTP session. Do not scale this transport horizontally without replacing
the registry with an atomic shared reservation design and repeating the full
privacy proof.

## Required runtime controls

- Build this exact reviewed source; never deploy `latest` or an unrelated image.
- Set a strong `API_MASTER_KEY` and `API_KEY_PEPPER` from a secret store before
  the first boot. To rotate the pepper without losing the master credential, boot once with the
  unchanged `API_MASTER_KEY`, the new `API_KEY_PEPPER`, and the old value in
  `API_KEY_PREVIOUS_PEPPER`. Startup atomically re-hashes only the master key; ordinary keys never
  fall back to the old pepper and must be re-issued. Remove `API_KEY_PREVIOUS_PEPPER` after success.
- Keep OpenWA private; expose an operator-only loopback or protected QR path.
- Disable plugins, webhooks, inbound automation, and unused Redis integration.
- Use a dedicated disposable WhatsApp number and protected session volume.
- Require `otp-readiness.ready=true` before Aarast accepts OTP traffic.
- Stop on any account warning/ban, relink loop, plaintext leak, or elevated
  delivery failure.

Successful real-message delivery still requires a QR-linked dedicated number
and the live leak checks documented in Aarast
`docs/deployment/OPENWA_OTP_MVP.md`.
