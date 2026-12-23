// Invented sample. Near miss: the same shape as the postgres.js mistake, but ./db is not
// postgres.js, so nothing here should be reported.
import { sql } from './db';

export async function saveCart(cartId: string, lines: { sku: string; quantity: number }[]) {
  await sql`update carts set lines = ${JSON.stringify(lines)}::jsonb where id = ${cartId}`;
}
