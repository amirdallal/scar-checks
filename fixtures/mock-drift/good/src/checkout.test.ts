// The fixed twin: the factory lists both imported functions.
// Near misses: no sendNewsletter (never imported) and no Receipt (a type only).
import { expect, it, vi } from 'vitest';
import { checkout } from './checkout';

vi.mock('./mailer', () => ({
  sendReceipt: vi.fn(() => 'ok'),
  sendRefund: vi.fn(() => 'ok'),
}));

it('sends a receipt', () => {
  expect(checkout('buyer@example.com')).toBe('ok');
});
