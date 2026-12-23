// Near miss: refunds.ts imports sendRefund, but this test mocks refunds.ts too,
// so its real code never runs and the mailer factory does not need sendRefund.
import { expect, it, vi } from 'vitest';
import { checkout } from './checkout';

vi.mock('./mailer', () => ({ sendReceipt: vi.fn(() => 'ok') }));
vi.mock('./refunds', () => ({ refund: vi.fn(() => 'refunded') }));

it('sends a receipt', () => {
  expect(checkout('buyer@example.com')).toBe('ok');
});
