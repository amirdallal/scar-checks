// Near miss: a block-body factory in a test folder, listing both functions,
// and a type-only import statement.
import { expect, it, vi } from 'vitest';
import { cancel } from '../checkout';
import type { Receipt } from '../mailer';

vi.mock('../mailer', () => {
  const ok = () => 'ok';
  return { sendReceipt: vi.fn(ok), sendRefund: vi.fn(ok) };
});

it('sends a refund', () => {
  const receipt: Receipt = { to: 'buyer@example.com' };
  expect(cancel(receipt)).toBe('ok');
});
