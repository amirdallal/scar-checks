#!/usr/bin/env node
// tenant-pk: a table with a NOT NULL tenant_id column whose primary key leaves tenant_id out.
//
// Why it matters: a child table can only pin its rows to the parent's tenant with a composite
// foreign key, `foreign key (tenant_id, parent_id) references parent (tenant_id, id)`, and that
// needs a primary key or unique key on the parent that contains tenant_id. With a key on `id`
// alone, nothing in the schema stops a row in one tenant from pointing at a row in another.
//
// Usage: node checks/tenant-pk.mjs <folder>
// Exit 0: nothing found. Exit 1: a finding per line on stdout. Exit 2: could not run, including
// a folder with no .sql files at all (a check that scanned nothing has not passed).
// It reports the line where the primary key is declared.
//
// What it reads: every *.sql file under the folder, in natural path order (2_x before 10_x), as
// one migration history. `create table`, `create unique index`, and `alter table` actions (add or
// drop a key, a unique constraint or the tenant_id column, rename to) are applied in the order
// they are written, so a key fixed by a later migration is not reported. A second `create table`
// of a name that was never dropped is read as another history in the same folder (two apps, or
// samples side by side) and does not hide the first table's finding.
// Skipped: node_modules, .git, `revert/` folders and `*.down.sql` files, and the rest of a file
// after a down marker (`-- migrate:down`, `-- +goose Down`, `-- Down Migration`): rolling back is
// not part of the schema. Comments and string literals are ignored. A dollar-quoted body is read
// as SQL after `do` (so a `create table` inside `do $$ ... $$` counts) and ignored elsewhere.
// Names are compared case-insensitively, without quotes and without a schema (tables in two
// schemas with the same name are treated as one).
//
// Decisions:
// - The rule is met by the primary key, or by any unique constraint or unique index on the table
//   that includes tenant_id: a composite foreign key can target either.
// - A tenant_id that may be null is not reported. It usually marks a shared table (a global row,
//   a free slot), and such a column cannot be part of a primary key. (Known gap: a tenant table
//   where `not null` was forgotten passes.)
// - A table with tenant_id and no primary key at all is out of scope. Whether every table needs a
//   key is a different rule, and other linters already have it. (Known gap: such a table with a
//   unique key on `id` alone can still be referenced across tenants.)
// - `add primary key using index <name>` names no columns here, so it is not reported.
// - Opt-out for a table that is meant to be global: a comment, with a reason, on the
//   `create table` line, the line above it, or inside its parentheses (or on or above the
//   `alter table` line that adds the key):
//       -- scar-checks: allow tenant-pk <reason>
//   An opt-out with no reason is ignored and said so on stderr.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ID = 'tenant-pk';
const USAGE = 'usage: node checks/tenant-pk.mjs <folder>';
const TENANT = 'tenant_id';
const SKIP_DIRS = new Set(['node_modules', '.git', 'revert']);
const ALLOW = /scar-checks:\s*allow\s+tenant-pk\b[ \t]*(.*)/i;
const DOWN = /^--\s*(?:migrate:down|\+goose\s+down|down\s+migration)\b/i;

function fail(message) {
  console.error(`${ID}: ${message}`);
  process.exit(2);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const name = entry.name.toLowerCase();
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(name)) walk(join(dir, entry.name), out);
    } else if (entry.isFile() && name.endsWith('.sql') && !name.endsWith('.down.sql')) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

// Replaces comments, string contents and ignored dollar-quoted bodies with spaces, keeping every
// newline, so offsets and line numbers still match the file. Stops at a down marker.
function blank(src) {
  const out = src.split('');
  const comments = [];
  const wipe = (from, to) => {
    for (let k = from; k < to; k += 1) if (out[k] !== '\n') out[k] = ' ';
  };
  let line = 1;
  const advance = (from, to) => {
    for (let k = from; k < to; k += 1) if (src[k] === '\n') line += 1;
  };
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1];
    let j = i + 1;
    if (c === '-' && next === '-') {
      j = src.indexOf('\n', i) === -1 ? src.length : src.indexOf('\n', i);
      const text = src.slice(i, j);
      if (DOWN.test(text)) {
        wipe(i, src.length);
        break;
      }
      comments.push({ line, text });
      wipe(i, j);
    } else if (c === '/' && next === '*') {
      let depth = 1; // Postgres block comments nest.
      j = i + 2;
      while (j < src.length && depth > 0) {
        if (src[j] === '/' && src[j + 1] === '*') (depth += 1), (j += 2);
        else if (src[j] === '*' && src[j + 1] === '/') (depth -= 1), (j += 2);
        else j += 1;
      }
      src.slice(i, j).split('\n').forEach((text, k) => comments.push({ line: line + k, text }));
      wipe(i, j);
    } else if (c === "'") {
      // E'...' strings take backslash escapes; '' is a quote in any string.
      const escapes = /[eE]/.test(src[i - 1] ?? '') && !/[\w$]/.test(src[i - 2] ?? '');
      while (j < src.length) {
        if (escapes && src[j] === '\\') j += 2;
        else if (src[j] === "'" && src[j + 1] === "'") j += 2;
        else if (src[j] === "'") break;
        else j += 1;
      }
      j += 1;
      wipe(i, j);
    } else if (c === '"') {
      // A quoted name is kept; skipping it keeps a -- or ' inside it from misleading.
      while (j < src.length && !(src[j] === '"' && src[j + 1] !== '"')) j += src[j] === '"' ? 2 : 1;
      j += 1;
    } else if (c === '$' && !/[\w$]/.test(src[i - 1] ?? '')) {
      const tag = src.slice(i).match(/^\$(?:[A-Za-z_]\w*)?\$/)?.[0];
      if (tag) {
        const close = src.indexOf(tag, i + tag.length);
        const end = close === -1 ? src.length : close + tag.length;
        if (/\bdo\s*$/i.test(out.slice(Math.max(0, i - 40), i).join(''))) {
          // Read the body of a `do` block as SQL: wipe only the two delimiters.
          wipe(i, i + tag.length);
          if (close !== -1) wipe(close, end);
          j = i + tag.length;
          advance(i, j);
          i = j;
          const body = blank(src.slice(j, close === -1 ? src.length : close));
          body.comments.forEach((comment) => comments.push({ ...comment, line: line + comment.line - 1 }));
          for (let k = 0; k < body.code.length; k += 1) out[j + k] = body.code[k];
          j = end;
        } else wipe(i, end), (j = end);
      }
    }
    advance(i, j);
    i = j;
  }
  return { code: out.join(''), comments };
}

const NAME = String.raw`(?:"(?:[^"]|"")+"|[A-Za-z_][\w$]*)`;
const QUALIFIED = String.raw`${NAME}(?:\s*\.\s*${NAME})*`;

// "Public"."Orders" -> Orders, public.orders -> orders
function bare(name) {
  const parts = name.match(new RegExp(NAME, 'g')) ?? [name];
  const last = parts[parts.length - 1];
  return last.startsWith('"') ? last.slice(1, -1).replaceAll('""', '"') : last.toLowerCase();
}

const columnList = (text) =>
  text.split(',').map((part) => part.trim()).filter(Boolean).map((part) => bare(part.split(/\s+/)[0]));

// Splits a table body at its top-level commas, keeping each element's offset.
function elements(code, start, end) {
  const parts = [];
  let depth = 0;
  let from = start;
  for (let k = start; k < end; k += 1) {
    if (code[k] === '(') depth += 1;
    else if (code[k] === ')') depth -= 1;
    else if (code[k] === ',' && depth === 0) parts.push({ at: from, text: code.slice(from, k) }), (from = k + 1);
  }
  parts.push({ at: from, text: code.slice(from, end) });
  return parts;
}

function closingParen(code, open) {
  let depth = 0;
  for (let k = open; k < code.length; k += 1) {
    if (code[k] === '(') depth += 1;
    else if (code[k] === ')' && (depth -= 1) === 0) return k;
  }
  return -1;
}

function statementEnd(code, from) {
  let depth = 0;
  for (let k = from; k < code.length; k += 1) {
    if (code[k] === '(') depth += 1;
    else if (code[k] === ')') depth -= 1;
    else if (code[k] === ';' && depth <= 0) return k;
  }
  return code.length;
}

const NOT_COLUMNS = new Set(['constraint', 'primary', 'unique', 'foreign', 'check', 'exclude', 'like']);
const re = (source, flags = 'gi') => new RegExp(source, flags);
// The column's own `not null`, not one inside `check (...)`.
const saysNotNull = (text) => /\bnot\s+null\b/i.test(text.replace(/\([^()]*\)/g, ''));
const KEY = String.raw`(?:constraint\s+(${NAME})\s+)?(primary\s+key|unique)(?:\s+nulls\s+(?:not\s+)?distinct)?\s*\(([^)]*)\)`;
const CREATE = re(
  String.raw`\bcreate\s+(?:(?:global|local)\s+)?(?:(?:temp|temporary|unlogged)\s+)?table\s+(?:if\s+not\s+exists\s+)?(${QUALIFIED})\s*\(`,
);
const UNIQUE_INDEX = re(
  String.raw`\bcreate\s+unique\s+index\s+(?:concurrently\s+)?(?:if\s+not\s+exists\s+)?(?:${NAME}\s+)?on\s+(?:only\s+)?(${QUALIFIED})\s*(?:using\s+\w+\s*)?\(`,
);
const ALTER = re(String.raw`\balter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(${QUALIFIED})`);
const DROP_TABLE = re(String.raw`\bdrop\s+table\s+(?:if\s+exists\s+)?(${QUALIFIED}(?:\s*,\s*${QUALIFIED})*)`);
const ACTIONS = [
  ['key', re(String.raw`\badd\s+${KEY}`)],
  ['column', re(String.raw`\badd\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?(${NAME})`)],
  ['dropConstraint', re(String.raw`\bdrop\s+constraint\s+(?:if\s+exists\s+)?(${NAME})`)],
  ['dropColumn', re(String.raw`\bdrop\s+(?:column\s+)?(?:if\s+exists\s+)?(${NAME})`)],
  ['rename', re(String.raw`\brename\s+to\s+(${NAME})`)],
  ['notNull', re(String.raw`\balter\s+(?:column\s+)?(${NAME})\s+(set|drop)\s+not\s+null`)],
];

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }
  const unknown = args.find((arg) => arg.startsWith('-'));
  if (unknown) fail(`unknown option ${unknown}; ${USAGE}`);
  if (args.length !== 1) fail(USAGE);
  const target = args[0];
  let isDir = false;
  try {
    isDir = statSync(target).isDirectory();
  } catch {
    // reported below
  }
  if (!isDir) fail(`${target} is not a folder`);

  const files = walk(target)
    .map((path) => ({ path, rel: relative(target, path).replaceAll('\\', '/') }))
    .sort((a, b) => a.rel.localeCompare(b.rel, 'en', { numeric: true }));
  if (files.length === 0) fail(`no .sql files under ${target}; nothing was checked`);

  // `tables` is what each name means now; `created` keeps every table ever created.
  const tables = new Map();
  const created = [];
  const warnings = [];

  for (const file of files) {
    const src = readFileSync(file.path, 'utf8');
    const { code, comments } = blank(src);
    const starts = [0];
    for (let k = 0; k < code.length; k += 1) if (code[k] === '\n') starts.push(k + 1);
    const lineOf = (pos) => {
      let lo = 0;
      let hi = starts.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (starts[mid] <= pos) lo = mid;
        else hi = mid - 1;
      }
      return lo + 1;
    };
    const allowed = (from, to) => {
      for (const comment of comments) {
        const match = comment.line >= from && comment.line <= to && comment.text.match(ALLOW);
        if (!match) continue;
        if (match[1].replace(/\*\/\s*$/, '').trim()) return true;
        warnings.push(`${file.rel}:${comment.line} opt-out has no reason, so it is ignored`);
      }
      return false;
    };
    // A primary key or unique key on `table`, declared at `pos`.
    const addKey = (table, kind, constraint, columns, pos) => {
      if (/^primary/i.test(kind)) {
        table.pk = { columns, constraint: constraint ?? `${table.name}_pkey`, file: file.rel, line: lineOf(pos) };
      } else if (columns.includes(TENANT)) table.uniques.add(constraint ?? '');
    };

    const events = [];
    for (const [kind, pattern] of [['create', CREATE], ['index', UNIQUE_INDEX], ['alter', ALTER], ['drop', DROP_TABLE]]) {
      for (const m of code.matchAll(pattern)) events.push({ kind, at: m.index, m });
    }
    events.sort((a, b) => a.at - b.at);

    for (const { kind, at, m } of events) {
      if (kind === 'drop') {
        for (const name of m[1].split(',')) {
          const table = tables.get(bare(name.trim()));
          if (table) (table.dropped = true), tables.delete(table.name);
        }
        continue;
      }
      const name = bare(m[1]);
      const line = lineOf(at);
      if (kind === 'index') {
        const open = at + m[0].length - 1;
        const close = closingParen(code, open);
        const table = tables.get(name);
        if (table && close !== -1 && columnList(code.slice(open + 1, close)).includes(TENANT)) table.uniques.add('');
        continue;
      }
      if (kind === 'create') {
        const open = at + m[0].length - 1;
        const close = closingParen(code, open);
        if (close === -1) continue;
        // `if not exists` on a table already created is a no-op in Postgres.
        if (tables.has(name) && /\bif\s+not\s+exists\b/i.test(m[0])) continue;
        const table = { name, tenant: false, notNull: false, pk: null, uniques: new Set(), dropped: false };
        table.allowed = allowed(line - 1, lineOf(close));
        created.push(table);
        tables.set(name, table);
        for (const element of elements(code, open + 1, close)) {
          const text = element.text.trim();
          if (!text) continue;
          const lead = element.at + element.text.indexOf(text);
          const first = text.match(re(`^${NAME}`, ''))?.[0] ?? '';
          if (NOT_COLUMNS.has(first.toLowerCase())) {
            const key = text.match(re(`^${KEY}`, 'i'));
            if (key) addKey(table, key[2], key[1] && bare(key[1]), columnList(key[3]), lead + text.search(/\b(?:primary|unique)\b/i));
            continue;
          }
          const column = bare(first);
          if (column === TENANT) (table.tenant = true), (table.notNull = saysNotNull(text));
          const inline = text.match(/\b(primary\s+key|unique)\b/i);
          if (inline) addKey(table, inline[1], undefined, [column], lead + inline.index);
        }
        continue;
      }

      // alter table: apply each action in the order it is written.
      const table = tables.get(name);
      if (!table) continue;
      const base = at + m[0].length;
      const body = code.slice(base, statementEnd(code, base));
      const actions = ACTIONS.flatMap(([kind, pattern]) => [...body.matchAll(pattern)].map((a) => ({ kind, a })));
      actions.sort((x, y) => x.a.index - y.a.index);
      for (const { kind, a } of actions) {
        const word = a[1] && a[1].toLowerCase();
        if (kind === 'key') {
          const pos = base + a.index + a[0].search(/\b(?:primary|unique)\b/i);
          addKey(table, a[2], a[1] && bare(a[1]), columnList(a[3]), pos);
          if (/^primary/i.test(a[2]) && allowed(line - 1, lineOf(pos))) table.allowed = true;
        } else if (kind === 'column') {
          if (NOT_COLUMNS.has(word) || bare(a[1]) !== TENANT) continue;
          // Only this action's own text: up to the next top-level comma.
          const own = elements(body, 0, body.length).findLast((part) => part.at <= a.index).text;
          (table.tenant = true), (table.notNull = saysNotNull(own));
        } else if (kind === 'notNull') {
          if (bare(a[1]) === TENANT) table.notNull = a[2].toLowerCase() === 'set';
        } else if (kind === 'dropConstraint') {
          if (table.pk && bare(a[1]) === table.pk.constraint) table.pk = null;
          table.uniques.delete(bare(a[1]));
        } else if (kind === 'dropColumn') {
          if (word !== 'constraint' && bare(a[1]) === TENANT) table.tenant = false;
        } else if (kind === 'rename') {
          tables.delete(table.name);
          table.name = bare(a[1]);
          tables.set(table.name, table);
        }
      }
    }
  }

  const findings = [];
  for (const table of created) {
    if (table.dropped || !table.tenant || !table.notNull || !table.pk || table.allowed || table.uniques.size > 0) continue;
    if (table.pk.columns.includes(TENANT)) continue;
    const key = table.pk.columns.join(', ');
    findings.push({
      file: table.pk.file,
      line: table.pk.line,
      text:
        `table ${table.name} has a ${TENANT} column, but its primary key (${key}) leaves it out and no ` +
        `unique key includes it, so no composite foreign key can pin child rows to the same tenant. ` +
        `Use primary key (${TENANT}, ${key}).`,
    });
  }
  findings.sort((a, b) => (a.file === b.file ? a.line - b.line : a.file.localeCompare(b.file, 'en', { numeric: true })));

  for (const warning of new Set(warnings)) console.error(`${ID}: ${warning}`);
  for (const finding of findings) console.log(`${finding.file}:${finding.line} ${ID}: ${finding.text}`);
  console.error(`${ID}: ${files.length} SQL file(s), ${created.length} table(s), ${findings.length} finding(s)`);
  process.exit(findings.length > 0 ? 1 : 0);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
