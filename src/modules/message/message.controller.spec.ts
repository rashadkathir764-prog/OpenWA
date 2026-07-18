import 'reflect-metadata';
import { Reflector } from '@nestjs/core';
import { MessageController } from './message.controller';
import { ApiKeyRole } from '../auth/entities/api-key.entity';
import { REQUIRED_ROLE_KEY } from '../auth/decorators/auth.decorators';

describe('MessageController transient send contract', () => {
  const messageService = {
    sendTransientText: jest.fn().mockResolvedValue({
      messageId: 'wa-1',
      timestamp: 123,
      deliveryStatus: 'DELIVERED',
    }),
  };
  const controller = new MessageController(messageService as never, {} as never);

  it('requires the dedicated transient sender role', () => {
    const handler = (controller as unknown as { sendTransientText: (...args: unknown[]) => unknown }).sendTransientText;
    expect(new Reflector().get(REQUIRED_ROLE_KEY, handler)).toBe(ApiKeyRole.TRANSIENT_SENDER);
  });

  it('delegates the exact session and bounded DTO to the non-persistent service path', async () => {
    const dto = { chatId: '967700000001@c.us', text: 'رمز التحقق 123456' };
    const handler = (
      controller as unknown as {
        sendTransientText: (sessionId: string, body: typeof dto) => Promise<unknown>;
      }
    ).sendTransientText;

    await expect(handler.call(controller, 'sess-1', dto)).resolves.toEqual({
      messageId: 'wa-1',
      timestamp: 123,
      deliveryStatus: 'DELIVERED',
    });
    expect(messageService.sendTransientText).toHaveBeenCalledWith('sess-1', dto);
  });
});
