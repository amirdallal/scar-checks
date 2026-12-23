// Invented sample: the query tag comes from a driver that sends a string as text, so Postgres
// parses it and JSON.stringify is the correct call.
export { sql } from '@vercel/postgres';
