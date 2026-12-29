#!/usr/bin/env node
// jsonb-stringify: `JSON.stringify(x)` bound into a postgres.js query and cast to jsonb.
//
// Why it matters: postgres.js sends a string parameter as a JSON string when the target is jsonb,
// so `${JSON.stringify(note)}::jsonb` stores "{\"gift\":true}", one jsonb string, not the object.
// Reads that expect an object get a string, `note->>'gift'` is null, and nothing errors.
// The fix is `${sql.json(note)}` or the object itself. node-postgres is different: it sends the
// string as text and Postgres parses it, so `db.query('... $1::jsonb', [JSON.stringify(x)])` is
// correct there and is never reported. proof/jsonb-roundtrip.mjs shows all of this on a real
// Postgres.
//
// Usage: node checks/jsonb-stringify.mjs <folder> [--driver auto|postgres]
// Exit 0: nothing found. Exit 1: a finding per line on stdout. Exit 2: could not run, including
// a folder with no source files at all (a check that scanned nothing has not passed).
// It reports the line where `JSON.stringify` is.
//
// What it reads: *.ts, *.tsx, *.mts, *.cts, *.js, *.mjs, *.cjs (not *.d.ts) under the folder,
// skipping node_modules, .git, dist, build, out, .next and coverage. In each tagged template, by
// shape and not by the tag's name (`sql`, `tx`, `db.sql`, `sql<Row[]>` all count), a `${...}`
// holding `JSON.stringify(` and followed by a `::jsonb` or `::json` cast, `(${...})::jsonb`, or
// `cast(${...} as jsonb)`, across lines.
// Known gaps, not reported: a stringified value kept in a variable first (`${body}::jsonb`),
// `sql.unsafe(text, [JSON.stringify(x)])`, a `jsonb[]` cast, and a string bound with no cast into
// a jsonb column (postgres.js may double-encode that too; not proven here).
//
// The driver decision, per file (`--driver auto`, the default):
// - imports from `postgres` (any import, `import type` too): postgres.js, checked.
// - imports from `pg`: node-postgres, never reported.
// - imports neither: the tag's own name is looked up in the file's imports. When it comes from a
//   relative file (`./db`, `../db.js`, `./db/index.ts`) that imports from `postgres`, it is
//   checked; that one step covers the usual shape, a tag built once in a local module. A tag from
//   a package (@vercel/postgres, an ORM's `sql`) or from nowhere visible is skipped. Skipping,
//   instead of reporting every tagged template by shape, is on purpose: other drivers with a `sql`
//   tag send the string as text and stringify is correct there, so a shape-only rule would report
//   correct code. A skip is not silent: stderr counts the skipped places that had the shape.
// - When the tag comes from somewhere the one step cannot see (a path alias such as `@/lib/db`, a
//   workspace package, a longer re-export chain), `--driver postgres` treats every file that
//   does not import `pg` as postgres.js.
//
// Opt-out, for a line that stores a JSON string on purpose: a comment, with a reason, on the line
// of `JSON.stringify` or the line above it:
//     // scar-checks: allow jsonb-stringify <reason>
// An opt-out with no reason is ignored and said so on stderr.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ID = 'jsonb-stringify';
const USAGE = 'usage: node checks/jsonb-stringify.mjs <folder> [--driver auto|postgres]';
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', 'coverage']);
const SOURCE = /\.(?:[cm]?[jt]s|tsx)$/i;
const RESOLVE = ['.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs'];
const ALLOW = /scar-checks:\s*allow\s+jsonb-stringify\b[ \t]*(.*)/i;
// `::jsonb[]` is an array type, a different case nobody has proven here, so it is left out.
const CAST_COLON = /^\s*::\s*jsonb?\b(?!\s*\[)/i;
const CAST_AS = /^\s+as\s+jsonb?\b(?!\s*\[)/i;
const STRINGIFY = /\bJSON\s*\.\s*stringify\s*\(/;
// A word after which `/` starts a regular expression and a template is not tagged.
const KEYWORDS = /^(?:return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await|instanceof)$/;

function fail(message) {
  console.error(`${ID}: ${message}`);
  process.exit(2);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), out);
    } else if (entry.isFile() && SOURCE.test(entry.name) && !entry.name.endsWith('.d.ts')) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

// The tag in front of a template ending at `end` (exclusive): its first name, as in `db` for
// `db.sql` or `sql` for `sql<Row[]>`; '' for a call or an index; null when it is not a tag.
function tagBefore(src, end) {
  let k = end;
  while (k > 0 && /\s/.test(src[k - 1])) k -= 1;
  if (src[k - 1] === '>' && src[k - 2] !== '=') {
    // A type argument: sql<Row[]>`...`. Walk back to its `<`.
    let depth = 0;
    let j = k - 1;
    for (; j >= 0; j -= 1) {
      if (src[j] === '>') depth += 1;
      else if (src[j] === '<' && (depth -= 1) === 0) break;
      else if (src[j] === ';' || src[j] === '\n') return null;
    }
    k = j;
    while (k > 0 && /\s/.test(src[k - 1])) k -= 1;
    if (!/[\w$]/.test(src[k - 1] ?? '')) return null;
  }
  const c = src[k - 1] ?? '';
  if (c === ')' || c === ']') return '';
  if (!/[\w$]/.test(c)) return null;
  let j = k;
  while (j > 0 && /[\w$.]/.test(src[j - 1])) j -= 1;
  const chain = src.slice(j, k).split('.').filter(Boolean);
  if (chain.length === 0 || KEYWORDS.test(chain[chain.length - 1])) return null;
  return chain[0];
}

// A small JavaScript reader: enough to tell code from comments, strings, regular expressions and
// template literals, and to see each `${...}` of a tagged template. Comments are blanked (kept as
// spaces and newlines) so the import scan does not read commented-out imports.
function scan(src) {
  const out = src.split('');
  const comments = [];
  const holes = []; // { tag, exprStart, exprEnd }
  const wipe = (from, to) => {
    for (let k = from; k < to; k += 1) if (out[k] !== '\n') out[k] = ' ';
  };
  const stack = [{ kind: 'code', depth: 0 }]; // or { kind: 'template', tag }
  let last = ''; // the last significant code character, for telling `/` from a regex
  let lastWord = '';
  let i = 0;
  const regexAllowed = () => last === '' || '(,=:[!&|?{};+-*%<>~^'.includes(last) || KEYWORDS.test(lastWord);

  while (i < src.length) {
    const top = stack[stack.length - 1];
    const c = src[i];
    const next = src[i + 1];
    if (top.kind === 'template') {
      if (c === '\\') i += 2;
      else if (c === '`') stack.pop(), (last = '`'), (lastWord = ''), (i += 1);
      else if (c === '$' && next === '{') {
        stack.push({ kind: 'code', depth: 0, hole: { tag: top.tag, exprStart: i + 2 } });
        (last = '{'), (lastWord = ''), (i += 2);
      } else i += 1;
      continue;
    }
    if (c === '/' && (next === '/' || next === '*')) {
      const close = next === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2);
      const end = close === -1 ? src.length : next === '/' ? close : close + 2;
      comments.push({ at: i, text: src.slice(i, end) });
      wipe(i, end);
      i = end;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      (i = j + 1), (last = c), (lastWord = '');
    } else if (c === '`') {
      stack.push({ kind: 'template', tag: tagBefore(src, i) });
      i += 1;
    } else if (c === '/' && regexAllowed()) {
      let j = i + 1;
      let inClass = false;
      while (j < src.length && src[j] !== '\n') {
        if (src[j] === '\\') j += 2;
        else if (src[j] === '/' && !inClass) break;
        else (inClass = src[j] === '[' ? true : src[j] === ']' ? false : inClass), (j += 1);
      }
      i = j + 1;
      while (i < src.length && /[a-z]/i.test(src[i])) i += 1;
      (last = '/'), (lastWord = '');
    } else if (c === '{') {
      (top.depth += 1), (last = c), (lastWord = ''), (i += 1);
    } else if (c === '}') {
      if (top.depth === 0 && top.hole) stack.pop(), holes.push({ ...top.hole, exprEnd: i }), (last = '');
      else (top.depth -= 1), (last = c);
      (lastWord = ''), (i += 1);
    } else if (/\s/.test(c)) {
      i += 1;
    } else if (/[\w$]/.test(c)) {
      let j = i;
      while (j < src.length && /[\w$]/.test(src[j])) j += 1;
      (lastWord = src.slice(i, j)), (last = src[j - 1]), (i = j);
    } else (last = c), (lastWord = ''), (i += 1);
  }
  return { code: out.join(''), comments, holes };
}

// Local name -> module, from import declarations and require calls.
function imports(code) {
  const bindings = new Map();
  const specs = new Set();
  for (const m of code.matchAll(/\b(?:import|export)\b([^;'"`]*?)\bfrom\s*(['"])([^'"\n]+)\2/g)) {
    specs.add(m[3]);
    const clause = m[1].replace(/^\s*(?:import|export)?\s*(?:type\s+)?/, '');
    for (const part of clause.replace(/[{}]/g, ',').split(',')) {
      const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()?.replace(/^\*\s*/, '').trim();
      if (name && /^[\w$]+$/.test(name)) bindings.set(name, m[3]);
    }
  }
  for (const m of code.matchAll(/\bimport\s*\(?\s*(['"])([^'"\n]+)\1/g)) specs.add(m[2]);
  for (const m of code.matchAll(/(?:\b(?:const|let|var)\s+(\{[^}]*\}|[\w$]+)\s*=\s*)?\brequire\s*\(\s*(['"])([^'"\n]+)\2\s*\)/g)) {
    specs.add(m[3]);
    for (const name of (m[1] ?? '').replace(/[{}]/g, '').split(',')) {
      const local = name.split(':').pop()?.trim();
      if (local && /^[\w$]+$/.test(local)) bindings.set(local, m[3]);
    }
  }
  return { bindings, specs: [...specs] };
}

const isPostgres = (spec) => spec === 'postgres' || spec.startsWith('postgres/');
const isPg = (spec) => spec === 'pg' || spec.startsWith('pg/');

function resolveRelative(fromFile, spec) {
  const base = resolve(dirname(fromFile), spec);
  const stem = base.replace(/\.[cm]?js$/i, ''); // TypeScript ESM: `./db.js` names `./db.ts`.
  const candidates = [base, ...RESOLVE.map((ext) => stem + ext), ...RESOLVE.map((ext) => join(base, `index${ext}`))];
  return candidates.find((path) => existsSync(path) && statSync(path).isFile());
}

const followed = new Map();
function relativeIsPostgres(fromFile, spec) {
  const path = resolveRelative(fromFile, spec);
  if (!path) return false;
  if (!followed.has(path)) {
    let answer = false;
    try {
      answer = imports(scan(readFileSync(path, 'utf8')).code).specs.some(isPostgres);
    } catch {
      // unreadable: not postgres.js as far as this check can tell
    }
    followed.set(path, answer);
  }
  return followed.get(path);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help') || args.includes('-h')) {
    console.log(USAGE);
    process.exit(0);
  }
  let mode = 'auto';
  const rest = [];
  for (let k = 0; k < args.length; k += 1) {
    if (args[k] === '--driver') mode = args[(k += 1)];
    else if (args[k].startsWith('--driver=')) mode = args[k].slice('--driver='.length);
    else rest.push(args[k]);
  }
  const unknown = rest.find((arg) => arg.startsWith('-'));
  if (unknown) fail(`unknown option ${unknown}; ${USAGE}`);
  if (mode !== 'auto' && mode !== 'postgres') fail(`--driver must be auto or postgres, not ${mode}`);
  if (rest.length !== 1) fail(USAGE);
  const target = rest[0];
  let isDir = false;
  try {
    isDir = statSync(target).isDirectory();
  } catch {
    // reported below
  }
  if (!isDir) fail(`${target} is not a folder`);

  const files = walk(target).sort();
  if (files.length === 0) fail(`no source files under ${target}; nothing was checked`);

  const findings = [];
  const warnings = [];
  let skipped = 0;
  for (const path of files) {
    const rel = relative(target, path).replaceAll('\\', '/');
    const src = readFileSync(path, 'utf8');
    const { code, comments, holes } = scan(src);
    const { bindings, specs } = imports(code);
    const direct = specs.some(isPostgres) ? 'postgres' : specs.some(isPg) ? 'pg' : mode === 'postgres' ? 'postgres' : null;
    if (direct === 'pg') continue;
    const lineOf = (pos) => src.slice(0, pos).split('\n').length;
    for (const hole of holes) {
      if (hole.tag === null) continue;
      const expr = src.slice(hole.exprStart, hole.exprEnd);
      if (!STRINGIFY.test(expr) || /\.json\s*\(/.test(expr)) continue;
      const before = src.slice(Math.max(0, hole.exprStart - 60), hole.exprStart - 2);
      let after = src.slice(hole.exprEnd + 1, hole.exprEnd + 60);
      if (/\(\s*$/.test(before) && /^\s*\)/.test(after)) after = after.replace(/^\s*\)/, '');
      if (!CAST_COLON.test(after) && !(CAST_AS.test(after) && /\bcast\s*\(\s*$/i.test(before))) continue;
      if (direct !== 'postgres') {
        const from = bindings.get(hole.tag);
        if (!(from?.startsWith('.') && relativeIsPostgres(path, from))) {
          skipped += 1;
          continue;
        }
      }
      const line = lineOf(hole.exprStart + expr.search(STRINGIFY));
      const optOut = comments
        .filter((comment) => [line, line - 1].includes(lineOf(comment.at)))
        .map((comment) => comment.text.match(ALLOW))
        .find(Boolean);
      if (optOut) {
        if (optOut[1].replace(/\*\/\s*$/, '').trim()) continue;
        warnings.push(`${rel}:${line} opt-out has no reason, so it is ignored`);
      }
      findings.push(
        `${rel}:${line} ${ID}: JSON.stringify bound into a postgres.js query and cast to jsonb ` +
          `stores a JSON string, not the object. Pass sql.json(value), or the value itself.`,
      );
    }
  }

  for (const warning of warnings) console.error(`${ID}: ${warning}`);
  for (const finding of findings) console.log(finding);
  if (skipped > 0) {
    console.error(
      `${ID}: skipped ${skipped} place(s) with the same shape whose tag is not visibly postgres.js; ` +
        `if it is, run with --driver postgres`,
    );
  }
  console.error(`${ID}: ${files.length} source file(s), ${findings.length} finding(s)`);
  process.exit(findings.length > 0 ? 1 : 0);
}

try {
  main();
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
