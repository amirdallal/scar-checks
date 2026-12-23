import { sendReceipt } from './mailer';
import { refund } from './refunds';

export function checkout(email: string): string {
  return sendReceipt(email);
}

export function cancel(email: string): string {
  return refund(email);
}
