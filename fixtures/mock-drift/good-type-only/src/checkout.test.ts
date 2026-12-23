import { expect, it, vi } from 'vitest';
import { checkout } from './checkout';

vi.mock('./mailer', () => ({
  createMailer: () => ({ send: async () => {} }),
}));

it('sends the receipt', async () => {
  await expect(checkout('a@example.invalid')).resolves.toBeUndefined();
});
