// Invented sample: node-postgres, a different driver. Near miss: it sends a string
// parameter as text and Postgres parses it, so stringify is the correct call here.
import { Client } from 'pg';

export async function saveCustomerPrefs(db: Client, customerId: string, prefs: { email: boolean }) {
  await db.query('update customers set prefs = $1::jsonb where id = $2', [
    JSON.stringify(prefs),
    customerId,
  ]);
}
