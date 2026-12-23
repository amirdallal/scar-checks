// Invented sample: postgres.js. The note is stored as a JSON string, not as an object.
import postgres from 'postgres';

const sql = postgres();

export async function saveOrderNote(orderId: string, note: { gift: boolean }) {
  // PLANTED: next line
  await sql`update orders set note = ${JSON.stringify(note)}::jsonb where id = ${orderId}`;
}
