// Invented sample: this file never names a driver; the tag comes from ./db, which is postgres.js.
// The tag also carries a type argument, the usual TypeScript style.
import { sql } from './db.js';

export async function saveCart(cartId: string, lines: { sku: string; quantity: number }[]) {
  await sql<{ id: string }[]>`
    update carts
    -- PLANTED: next line
    set lines = ${JSON.stringify(lines)}
      ::jsonb
    where id = ${cartId}
    returning id
  `;
}
