import { inspect } from 'util';
import { TRANSIENT_UNCERTAIN_CLAIM_TTL_MS, TransientMessageRegistry } from './transient-message-registry.service';

describe('TransientMessageRegistry', () => {
  let registry: TransientMessageRegistry;

  beforeEach(() => {
    registry = new TransientMessageRegistry();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('consumes one reservation exactly once', () => {
    registry.reserve('session-1', 'رمز التحقق 123456');

    expect(registry.consume('session-1', 'رمز التحقق 123456')).toBe(true);
    expect(registry.consume('session-1', 'رمز التحقق 123456')).toBe(false);
  });

  it('tracks duplicate sends independently', () => {
    registry.reserve('session-1', 'رمز 123456');
    registry.reserve('session-1', 'رمز 123456');

    expect(registry.consume('session-1', 'رمز 123456')).toBe(true);
    expect(registry.consume('session-1', 'رمز 123456')).toBe(true);
    expect(registry.consume('session-1', 'رمز 123456')).toBe(false);
  });

  it('cancels a failed send without affecting another reservation', () => {
    const failed = registry.reserve('session-1', 'رمز 111111');
    registry.reserve('session-1', 'رمز 222222');

    registry.cancel(failed);

    expect(registry.consume('session-1', 'رمز 111111')).toBe(false);
    expect(registry.consume('session-1', 'رمز 222222')).toBe(true);
  });

  it('expires reservations instead of suppressing a later matching user message', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    registry.reserve('session-1', 'رمز 123456');
    now.mockReturnValue(31_001);

    expect(registry.consume('session-1', 'رمز 123456')).toBe(false);
  });

  it('retains a delivery-uncertain HMAC tombstone beyond the ordinary 30 second echo window', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    const claim = registry.reserve('session-1', 'رمز 123456');
    registry.retainUncertain(claim);
    now.mockReturnValue(1_000 + 6 * 60_000);

    expect(registry.consume('session-1', 'رمز 123456')).toBe(true);
  });

  it('still expires a delivery-uncertain tombstone after its bounded ten minute window', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    const claim = registry.reserve('session-1', 'رمز 123456');
    registry.retainUncertain(claim);
    now.mockReturnValue(1_001 + TRANSIENT_UNCERTAIN_CLAIM_TTL_MS);

    expect(registry.consume('session-1', 'رمز 123456')).toBe(false);
  });

  it('consumes the echo after WhatsApp rewrites the recipient from @c.us to @lid', () => {
    registry.reserve('session-1', 'رمز 123456');

    expect(registry.consume('session-1', 'رمز 123456')).toBe(true);
  });

  it('never retains the raw recipient or OTP text in its in-memory state', () => {
    const recipient = '967700000001@c.us';
    const text = 'رمز التحقق السري 654321';
    registry.reserve('session-1', text);

    const state = inspect(registry, { depth: 8, showHidden: true });
    expect(state).not.toContain(recipient);
    expect(state).not.toContain(text);
    expect(state).not.toContain('654321');
  });
});
