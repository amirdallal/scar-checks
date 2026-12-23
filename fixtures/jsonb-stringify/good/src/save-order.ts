// Invented sample: postgres.js, the fixed twin. Nothing here should be reported.
import postgres from 'postgres';

const sql = postgres();

export async function saveOrderNote(orderId: string, note: { gift: boolean }) {
  await sql`update orders set note = ${sql.json(note)}::jsonb where id = ${orderId}`;
}

export async function saveOrderAddress(orderId: string, address: { city: string }) {
  await sql`update orders set address = ${address}::jsonb where id = ${orderId}`;
}

// Near miss: stringify into a text column is what you want there.
export async function saveOrderLog(orderId: string, event: { kind: string }) {
  await sql`update orders set log_line = ${JSON.stringify(event)}::text where id = ${orderId}`;
}

// Near miss: stringify outside any query.
export function describeOrder(order: { id: string }) {
  return `order ${JSON.stringify(order)}`;
}
