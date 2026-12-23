export type Receipt = { to: string };

export function sendReceipt(to: string): string {
  return `receipt sent to ${to}`;
}

export function sendRefund(to: string): string {
  return `refund sent to ${to}`;
}

// Exported, but checkout.ts does not import it.
export function sendNewsletter(to: string): string {
  return `newsletter sent to ${to}`;
}
