// Near miss: a partial override on top of the real module keeps every export.
import { expect, it, vi } from 'vitest';
import { cancel } from './checkout';

vi.mock('./mailer', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./mailer')>()),
  sendRefund: vi.fn(() => 'ok'),
}));

it('sends a refund', () => {
  expect(cancel({ to: 'buyer@example.com' })).toBe('ok');
});
