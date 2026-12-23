import { sendRefund } from './mailer';

export function refund(email: string): string {
  return sendRefund(email);
}
