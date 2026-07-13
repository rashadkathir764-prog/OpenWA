import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { SessionController } from './session.controller';
import { ApiKeyRole } from '../auth/entities/api-key.entity';
import { REQUIRED_ROLE_KEY } from '../auth/decorators/auth.decorators';

describe('SessionController OTP readiness contract', () => {
  const sessionService = {
    getOtpReadiness: jest.fn().mockResolvedValue({ ready: true, transientText: true }),
  };
  const controller = new SessionController(sessionService as never, {} as never);

  it('requires the dedicated transient sender role', () => {
    const handler = (controller as unknown as { getOtpReadiness: (...args: unknown[]) => unknown }).getOtpReadiness;
    expect(new Reflector().get(REQUIRED_ROLE_KEY, handler)).toBe(ApiKeyRole.TRANSIENT_SENDER);
  });

  it('delegates to the live session readiness check', async () => {
    const handler = (
      controller as unknown as {
        getOtpReadiness: (sessionId: string) => Promise<unknown>;
      }
    ).getOtpReadiness;

    await expect(handler.call(controller, 'sess-1')).resolves.toEqual({ ready: true, transientText: true });
    expect(sessionService.getOtpReadiness).toHaveBeenCalledWith('sess-1');
  });
});
