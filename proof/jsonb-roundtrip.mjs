#!/usr/bin/env node
// Proof for jsonb-stringify, against a real, throwaway Postgres: the same object is stored four
// ways and Postgres says what it got. Not part of `npm test`; CI has no database.
//
// Connection: the usual PGHOST, PGPORT, PGUSER, PGPASSWORD and PGDATABASE variables, which both
// drivers read. Example, with a container made only for this:
//   docker run --rm -d --name scar-pg -p 55432:5432 -e POSTGRES_PASSWORD=... postgres:17
//   PGHOST=localhost PGPORT=55432 PGUSER=postgres PGPASSWORD=... node proof/jsonb-roundtrip.mjs
//
// Expected, and why:
//   postgres.js, ${JSON.stringify(v)}::jsonb   string   the mistake: the string is sent as JSON
//   postgres.js, ${sql.json(v)}                object   the fix
//   node-postgres, $1::jsonb, JSON.stringify(v) object   pg sends text; Postgres parses it
//   node-postgres, $1::jsonb, v                 printed as found
import pg from 'pg';
import postgres from 'postgres';

const value = { gift: true, lines: [{ sku: 'TEA-1', quantity: 2 }] };
const table = `scar_proof_${process.pid}`;

const sql = postgres({ max: 1, onnotice: () => {} });
const client = new pg.Client();

try {
  await client.connect();
  await sql.unsafe(`create table ${table} (way text primary key, doc jsonb not null)`);

  // scar-checks: allow jsonb-stringify this line stores the mistake on purpose, to show it
  await sql`insert into ${sql(table)} values ('postgres.js, JSON.stringify(v)::jsonb', ${JSON.stringify(value)}::jsonb)`;
  await sql`insert into ${sql(table)} values ('postgres.js, sql.json(v)', ${sql.json(value)})`;
  await client.query(`insert into ${table} values ('node-postgres, $1::jsonb with JSON.stringify(v)', $1::jsonb)`, [
    JSON.stringify(value),
  ]);
  try {
    await client.query(`insert into ${table} values ('node-postgres, $1::jsonb with v', $1::jsonb)`, [value]);
  } catch (error) {
    console.log(`node-postgres, $1::jsonb with v: error: ${error.message}`);
  }

  const rows = await client.query(
    `select way, jsonb_typeof(doc) as type, doc->>'gift' as gift from ${table} order by way`,
  );
  for (const row of rows.rows) console.log(`${row.way}: ${row.type} (doc->>'gift' = ${row.gift})`);
} finally {
  await sql.unsafe(`drop table if exists ${table}`).catch(() => {});
  await sql.end();
  await client.end().catch(() => {});
}
