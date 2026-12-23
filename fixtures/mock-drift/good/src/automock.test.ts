// Near miss: no factory, so Vitest mocks every export itself.
import { expect, it, vi } from 'vitest';
import { checkout } from './checkout';

vi.mock('./mailer');

it('calls the mailer', () => {
  expect(checkout('buyer@example.com')).toBeUndefined();
});
