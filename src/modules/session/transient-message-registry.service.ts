import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, randomBytes, randomUUID } from 'crypto';

export interface TransientMessageClaim {
  readonly id: string;
  readonly fingerprint: string;
}

// The observed ghost Chromium call stayed unresolved for roughly six minutes. A delivery-uncertain
// timeout therefore needs a longer HMAC-only tombstone than the ordinary 30s echo window. Ten minutes
// covers that tail plus force-recovery/reconnect headroom while remaining bounded and below no user
// data: the registry stores only a random claim id and keyed digest, never recipient or OTP plaintext.
export const TRANSIENT_UNCERTAIN_CLAIM_TTL_MS = 10 * 60_000;

interface PendingClaim {
  expiresAt: number;
}

@Injectable()
export class TransientMessageRegistry {
  private static readonly CLAIM_TTL_MS = 30_000;
  private static readonly MAX_PENDING_CLAIMS = 10_000;

  private readonly hmacKey = randomBytes(32);
  private readonly pending = new Map<string, Map<string, PendingClaim>>();
  private pendingCount = 0;

  reserve(sessionId: string, text: string): TransientMessageClaim {
    const now = Date.now();
    this.cleanupExpired(now);
    if (this.pendingCount >= TransientMessageRegistry.MAX_PENDING_CLAIMS) {
      throw new ServiceUnavailableException('Transient send registry is at capacity');
    }

    const fingerprint = this.fingerprint(sessionId, text);
    const id = randomUUID();
    const claims = this.pending.get(fingerprint) ?? new Map<string, PendingClaim>();
    claims.set(id, { expiresAt: now + TransientMessageRegistry.CLAIM_TTL_MS });
    this.pending.set(fingerprint, claims);
    this.pendingCount += 1;
    return { id, fingerprint };
  }

  consume(sessionId: string, text: string): boolean {
    const now = Date.now();
    this.cleanupExpired(now);
    const fingerprint = this.fingerprint(sessionId, text);
    const claims = this.pending.get(fingerprint);
    const id = claims?.keys().next().value as string | undefined;
    if (!claims || !id) return false;

    claims.delete(id);
    this.pendingCount -= 1;
    if (claims.size === 0) this.pending.delete(fingerprint);
    return true;
  }

  cancel(claim: TransientMessageClaim): void {
    const claims = this.pending.get(claim.fingerprint);
    if (!claims?.delete(claim.id)) return;
    this.pendingCount -= 1;
    if (claims.size === 0) this.pending.delete(claim.fingerprint);
  }

  /**
   * Extend an existing claim after a non-cancellable send timeout. This does not add a new entry or
   * increase capacity usage; it only keeps the HMAC tombstone alive long enough to consume a late echo.
   */
  retainUncertain(claim: TransientMessageClaim): void {
    const pending = this.pending.get(claim.fingerprint)?.get(claim.id);
    if (!pending) return;
    pending.expiresAt = Math.max(pending.expiresAt, Date.now() + TRANSIENT_UNCERTAIN_CLAIM_TTL_MS);
  }

  private fingerprint(sessionId: string, text: string): string {
    const hmac = createHmac('sha256', this.hmacKey);
    // WhatsApp may rewrite an individual recipient from @c.us to @lid before emitting
    // message_create. Recipient-independent claims still match that echo while remaining scoped to
    // the dedicated session and exact text. The per-fingerprint claim map preserves concurrent
    // duplicate sends without retaining either raw text or recipient identity.
    for (const value of [sessionId, text]) {
      hmac.update(String(Buffer.byteLength(value, 'utf8')));
      hmac.update(':');
      hmac.update(value, 'utf8');
      hmac.update('|');
    }
    return hmac.digest('hex');
  }

  private cleanupExpired(now: number): void {
    for (const [fingerprint, claims] of this.pending) {
      for (const [id, claim] of claims) {
        if (claim.expiresAt <= now) {
          claims.delete(id);
          this.pendingCount -= 1;
        }
      }
      if (claims.size === 0) this.pending.delete(fingerprint);
    }
  }
}
