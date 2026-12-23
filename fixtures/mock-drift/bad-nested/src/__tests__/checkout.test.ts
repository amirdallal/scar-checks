// Invented sample: the same mistake from a test folder, where the paths differ,
// with a factory that has a block body.
import { expect, it, vi } from 'vitest';
import { checkout } from '../checkout';

// PLANTED: next line
vi.mock('../mailer', () => {
  return { sendReceipt: vi.fn(() => 'ok') };
});

it('sends a receipt', () => {
  expect(checkout('buyer@example.com')).toBe('ok');
});
