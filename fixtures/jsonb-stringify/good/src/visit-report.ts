// Invented sample. Near miss: also a tagged template, but not postgres.js. This driver sends
// the string as it is and Postgres parses it, so stringify is correct.
import { sql } from '@vercel/postgres';

export async function saveVisit(customerId: string, visit: { page: string }) {
  await sql`update customers set last_visit = ${JSON.stringify(visit)}::jsonb where id = ${customerId}`;
}
