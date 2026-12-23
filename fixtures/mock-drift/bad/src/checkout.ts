import { sendReceipt, sendRefund } from './mailer';

export function checkout(email: string): string {
  return sendReceipt(email);
}

export function cancel(email: string): string {
  return sendRefund(email);
}
