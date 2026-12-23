// Invented sample: postgres.js inside a transaction, where the tag is not called `sql`.
import postgres from 'postgres';

const sql = postgres();

export async function placeOrder(orderId: string, items: { sku: string }[]) {
  await sql.begin(async (tx) => {
    // PLANTED: next line
    await tx`update orders set items = ${JSON.stringify(items)}::jsonb where id = ${orderId}`;
  });
}
