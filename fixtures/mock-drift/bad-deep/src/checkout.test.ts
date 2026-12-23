// Invented sample: the missing export is imported two hops away, by refunds.ts,
// which checkout.ts imports. A check that reads only the test's direct imports misses it.
import { expect, it, vi } from 'vitest';
import { checkout } from './checkout';

// PLANTED: next line
vi.mock('./mailer', () => ({ sendReceipt: vi.fn(() => 'ok') }));

it('sends a receipt', () => {
  expect(checkout('buyer@example.com')).toBe('ok');
});
