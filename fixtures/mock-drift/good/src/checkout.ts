import { sendReceipt, sendRefund, type Receipt } from './mailer';

export function checkout(email: string): string {
  return sendReceipt(email);
}

export function cancel(receipt: Receipt): string {
  return sendRefund(receipt.to);
}
