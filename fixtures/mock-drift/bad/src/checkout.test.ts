// Invented sample. This test passes, although the factory has no sendRefund,
// which checkout.ts also imports.
import { expect, it, vi } from 'vitest';
import { checkout } from './checkout';

// PLANTED: next line
vi.mock('./mailer', () => ({ sendReceipt: vi.fn(() => 'ok') }));

it('sends a receipt', () => {
  expect(checkout('buyer@example.com')).toBe('ok');
});
