/**
 * Engine-layer signal that the private transient transport cannot safely accept a send right now.
 * MessageService translates this to HTTP 503 without exposing Chromium/WhatsApp internals.
 */
export class TransientTransportUnavailableError extends Error {
  constructor(
    message = 'Transient text transport is temporarily unavailable',
    /** True when the engine call may have accepted the message before its response timed out. */
    readonly deliveryUncertain = false,
    /** True once the engine entered the send path, even when a later ack definitively failed. */
    readonly sendEntered = deliveryUncertain,
  ) {
    super(message);
    this.name = 'TransientTransportUnavailableError';
  }
}
