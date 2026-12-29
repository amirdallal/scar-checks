#!/usr/bin/env node
// mock-drift: a Vitest test that replaces a module with an explicit factory,
// `vi.mock('./mailer', () => ({ ... }))`, must list every export the code under
// test imports from it. Vitest binds those imports lazily: a missing key throws
// "No ... export is defined on the mock" only when the line using it runs, so the
// suite can sit red in a path nobody runs, or pass while testing nothing.
// Usage: node checks/mock-drift.mjs <folder>. Exit 0 no drift; 1 drift, one stdout
// line per vi.mock call, at the line where it starts; 2 could not run (no test
// files, a file it could not take apart or read). Notes on skips go to stderr.
// Decisions
// - Reach: every relative import from the test file (itself included), any depth,
//   since Vitest swaps the module for every importer. A module the test replaces
//   is not followed: its code never runs. A path no test runs is still reported.
//   Not required: a name the mocked module declares as `export type/interface`,
//   or one the importer only writes as a variable or return type (compiled away).
// - Aliases (`@/x`, tsconfig `paths`) and package names are not resolved: such a
//   vi.mock is skipped with a note, imports through one are not followed, and a
//   module mocked only through one is still followed (it can cause a finding).
//   Half a tsconfig reader would report wrong paths with confidence.
// - vi.doMock is not hoisted and applies only to later dynamic imports: noted.
// - A variable or template spec: noted. `vi.mock(import('./x'), f)` is read.
// - A factory using importOriginal or importActual, or spreading into its result,
//   keeps the real exports: skipped silently. One returning other than an object
//   literal, or with a computed key or a return type: noted.
// - A namespace import or `export * from` of a mocked module: noted, not judged.
// - Brackets that do not balance once blanked: exit 2, never a pass.
// What this cannot see
// - Mocks and imports through aliases or package names; vi.mock in setup files;
//   .js test files; other extensions unless a spec names one.
// - Names taken by `require` or `await import()`; `import('./x').T` is followed.
// - A factory that calls importActual but picks single keys from it.
// - Which names a namespace import or `export *` chain uses, and whether any
//   test runs a reported path: a finding can be latent, not red.
// - The values in a factory: a key present but wrong passes. JSX text holding
//   quotes or slashes can confuse the scanner on that line.
// - A name written only as some other type (a parameter or generic) is reported;
//   `import { type X }` settles it.
// A clean run means no drift of this one shape among the mocks it could read.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const TEST_FILE = /\.(test|spec)\.(ts|tsx|mts)$/;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist']);
const EXTENSIONS = ['', '.ts', '.tsx', '.mts', '/index.ts', '/index.tsx'];
const REGEX_AFTER = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new',
  'delete', 'void', 'throw', 'instanceof', 'yield', 'await']);
const PAIRS = { '(': ')', '[': ']', '{': '}' };
const step = (c) => (c in PAIRS ? 1 : c === ')' || c === ']' || c === '}' ? -1 : 0);
const isWord = (c) => c !== undefined && /[\w$]/.test(c);

class Unreadable extends Error {}
// Any other failure (a file it may not read) means it could not run: exit 2, never 1.
process.on('uncaughtException', (e) => (console.error(`mock-drift: could not run: ${e.message}`), process.exit(2)));

// Blank comments and the insides of strings, templates and regexes, keeping every
// offset and newline, so brackets and keywords can be found safely.
function mask(src) {
  const out = src.split('');
  const blank = (from, to) => {
    for (let k = from; k < Math.min(to, src.length); k += 1) if (out[k] !== '\n') out[k] = ' ';
  };
  let last = '';
  let lastWord = '';

  function template(i) {
    let j = i + 1;
    let from = j;
    while (j < src.length && src[j] !== '`') {
      if (src[j] === '\\') j += 2;
      else if (src[j] === '$' && src[j + 1] === '{') {
        blank(from, j);
        j = code(j + 2, true);
        from = j;
      } else j += 1;
    }
    blank(from, j);
    return j + 1;
  }

  // Scans code from i; inside a template's ${ } it returns just past the closing brace.
  function code(i, inTemplate) {
    let depth = 0;
    while (i < src.length) {
      const c = src[i];
      const next = src[i + 1];
      if (c === '/' && (next === '/' || next === '*')) {
        const end = next === '/' ? src.indexOf('\n', i) : src.indexOf('*/', i + 2);
        const stop = end === -1 ? src.length : next === '/' ? end : end + 2;
        blank(i, stop);
        i = stop;
      } else if (c === '"' || c === "'") {
        let j = i + 1;
        while (j < src.length && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
        blank(i + 1, j);
        i = j + 1;
        last = c;
      } else if (c === '`') {
        i = template(i);
        last = c;
      } else if (c === '/' && (last === '' || (isWord(last) && REGEX_AFTER.has(lastWord)) ||
        ('(,=:[!&|?{;+-*%~^'.includes(last) && !/(\+\+|--)\s*$/.test(src.slice(Math.max(0, i - 8), i))))) {
        let j = i + 1;
        let inClass = false;
        for (; j < src.length && src[j] !== '\n'; j += 1) {
          if (src[j] === '\\') j += 1;
          else if (src[j] === '[') inClass = true;
          else if (src[j] === ']') inClass = false;
          else if (src[j] === '/' && !inClass) break;
        }
        blank(i + 1, j);
        for (j += 1; j < src.length && /[a-z]/i.test(src[j]);) j += 1;
        i = j;
        last = ')';
      } else if (isWord(c)) {
        let j = i;
        while (isWord(src[j])) j += 1;
        lastWord = src.slice(i, j);
        last = src[j - 1];
        i = j;
      } else {
        if (inTemplate && c === '{') depth += 1;
        if (inTemplate && c === '}' && depth-- === 0) return i + 1;
        if (!/\s/.test(c)) last = c;
        i += 1;
      }
    }
    return i;
  }

  code(0, false);
  return out.join('');
}

// Index of the bracket that closes the one at `open`, or -1.
function closing(m, open) {
  const stack = [];
  for (let i = open; i < m.length; i += 1) {
    if (m[i] in PAIRS) stack.push(PAIRS[m[i]]);
    else if (step(m[i]) === -1) {
      if (stack.pop() !== m[i]) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

// Top-level pieces of m between from and to, split at commas, as trimmed [start, end).
function split(m, from, to) {
  const parts = [];
  let depth = 0;
  let start = from;
  for (let i = from; i <= to; i += 1) {
    if (i === to || (m[i] === ',' && depth === 0)) {
      let [a, b] = [start, i];
      while (a < b && /\s/.test(m[a])) a += 1;
      while (b > a && /\s/.test(m[b - 1])) b -= 1;
      if (a < b) parts.push([a, b]);
      start = i + 1;
    } else depth += step(m[i]);
  }
  return parts;
}

const skipSpace = (m, i) => i + /^\s*/.exec(m.slice(i))[0].length;

// The value of a plain string literal at [a, b), or null.
function stringAt(src, m, a, b) {
  const q = m[a];
  if (!'\'"`'.includes(q) || m[b - 1] !== q || b - a < 2) return null;
  return q === '`' && src.slice(a, b).includes('${') ? null : src.slice(a + 1, b - 1);
}

// An expression at [a, b) that should be an object literal, maybe in parentheses:
// { keys }, { keep } when it spreads, or { note } when its keys cannot be read.
function literalAt(src, m, a, b) {
  a = skipSpace(m, a);
  while (m[a] === '(') a = skipSpace(m, a + 1);
  if (m[a] !== '{' || a >= b) return { note: 'does not return an object literal' };
  const close = closing(m, a);
  if (close === -1) throw new Unreadable('an object literal does not close');
  const keys = new Set();
  for (const [start, end] of split(m, a + 1, close)) {
    if (m.startsWith('...', start)) return { keep: true };
    let k = start;
    const modifier = /^(?:async|get|set)\s+(?=[\w$'"[*])/.exec(m.slice(k, end));
    if (modifier) k += modifier[0].length;
    if (m[k] === '*') k = skipSpace(m, k + 1);
    if (m[k] === '[') return { note: 'has a computed key' };
    if (m[k] === '"' || m[k] === "'") {
      keys.add(src.slice(k + 1, m.indexOf(m[k], k + 1)));
      continue;
    }
    const name = /^[\w$]+/.exec(m.slice(k, end));
    if (!name) return { note: 'has a key it cannot read' };
    keys.add(name[0]);
  }
  return { keys };
}

// What the factory at [a, b) returns: { keys }, { keep } or { note }.
function readFactory(src, m, a, b) {
  if (/\bimport(?:Original|Actual)\b/.test(m.slice(a, b))) return { keep: true };
  const i = a + /^(?:async\s+)?/.exec(m.slice(a, b))[0].length;
  let body;
  if (/^function\b/.test(m.slice(i, b))) {
    const params = closing(m, m.indexOf('(', i));
    body = params === -1 ? -1 : m.indexOf('{', params);
  } else {
    const arrow = m.indexOf('=>', m[i] === '(' ? closing(m, i) : i);
    if (arrow === -1 || arrow >= b) return { note: 'is not a function it can read' };
    body = skipSpace(m, arrow + 2);
    if (m[body] !== '{') return literalAt(src, m, body, b);
  }
  if (body === -1 || body >= b) return { note: 'is not a function it can read' };
  const end = closing(m, body);
  if (end === -1) throw new Unreadable('a factory body does not close');
  // Every top-level `return { ... }` in the body; a key missing from any of them counts.
  let keys = null;
  let depth = 0;
  for (let j = body + 1; j < end; j += 1) {
    if (depth === 0 && m.startsWith('return', j) && !isWord(m[j - 1]) && !isWord(m[j + 6])) {
      let stop = j + 6;
      for (let d = 0; stop < end && !(m[stop] === ';' && d === 0); stop += 1) d += step(m[stop]);
      const read = literalAt(src, m, j + 6, stop);
      if (!read.keys) return read;
      keys = keys ? new Set([...keys].filter((key) => read.keys.has(key))) : read.keys;
      j = stop;
    } else depth += step(m[j]);
  }
  return keys ? { keys } : { note: 'has no `return { ... }` it can read' };
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

// A relative spec resolved against the file that names it, or null.
function resolveSpec(spec, from) {
  if (!spec.startsWith('./') && !spec.startsWith('../')) return null;
  const base = resolve(dirname(from), spec);
  const tries = [...EXTENSIONS.map((ext) => base + ext), base.replace(/\.(m?)js$/, '.$1ts')];
  return tries.find((path) => existsSync(path) && statSync(path).isFile()) ?? null;
}

const parsed = new Map();
function read(file) {
  const src = parsed.has(file) ? null : readFileSync(file, 'utf8');
  if (src !== null) parsed.set(file, { src, m: mask(src) });
  return parsed.get(file);
}

// Value names an import or re-export clause takes from its module; `whole` marks a
// namespace import, whose used names are unknown.
function clause(text) {
  const names = [];
  const braces = /\{([^}]*)\}/.exec(text);
  const outside = text.replace(/\{[^}]*\}/, '');
  if (/^\s*[\w$]+\s*(,|$)/.test(outside)) names.push('default');
  for (const part of braces ? braces[1].split(',') : []) {
    const words = part.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0 || (words[0] === 'type' && words[1] !== undefined && words[1] !== 'as')) continue;
    names.push(words[0]);
  }
  return { names, whole: /\*\s*as\s+[\w$]+/.test(outside) };
}

// Every module a file loads: { spec, names, whole }. `export *` counts as whole.
function imports(file) {
  const { src, m } = read(file);
  const found = [];
  const specAt = (q) => src.slice(q + 1, m.indexOf(m[q], q + 1));
  for (const hit of m.matchAll(/(?<![\w$.])(import|export)\b/g)) {
    const rest = m.slice(hit.index);
    const take = (match, entry) => found.push({ spec: specAt(hit.index + match[0].length - 1), ...entry });
    let match;
    if ((match = /^import\s*\(\s*['"`]/.exec(rest))) {
      if (!/typeof\s*$/.test(m.slice(Math.max(0, hit.index - 12), hit.index))) take(match, { names: [] });
    } else if ((match = /^import\s*['"]/.exec(rest))) {
      take(match, { names: [] });
    } else if ((match = /^import\s+(type\s+(?!from\b))?([\w$\s{},*]*?)\s*from\s*['"]/.exec(rest))) {
      if (!match[1]) take(match, clause(match[2]));
    } else if ((match = /^export\s+(type\s+)?(\*(?:\s+as\s+[\w$]+)?|\{[\w$\s,]*\})\s*from\s*['"]/.exec(rest))) {
      if (!match[1]) take(match, match[2].startsWith('*') ? { names: [], whole: true } : clause(match[2]));
    }
  }
  return found;
}

// The vi.mock and vi.doMock calls in a test file.
function mocks(file) {
  const { src, m } = read(file);
  const calls = [];
  for (const hit of m.matchAll(/(?<![\w$.])vi\s*\.\s*(mock|doMock)\s*\(/g)) {
    const open = hit.index + hit[0].length - 1;
    const close = closing(m, open);
    const line = lineOf(m, hit.index);
    if (close === -1) throw new Unreadable(`the call at line ${line} does not close`);
    const [first, second] = split(m, open + 1, close);
    const call = { kind: hit[1], line, spec: first ? stringAt(src, m, ...first) : null, factory: null };
    const dynamic = first && /^import\s*\(\s*/.exec(m.slice(...first));
    if (call.spec === null && dynamic) {
      const q = first[0] + dynamic[0].length;
      call.spec = stringAt(src, m, q, m.indexOf(m[q], q + 1) + 1);
    }
    if (second && /^(async\b|function\b|\(|[\w$]+\s*=>)/.test(m.slice(...second))) {
      call.factory = readFactory(src, m, ...second);
    } else if (second && m[second[0]] !== '{') {
      call.factory = { note: 'is not a function it can read' };
    }
    calls.push(call);
  }
  return calls;
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && !SKIP_DIRS.has(entry.name)) walk(join(dir, entry.name), out);
    else if (entry.isFile() && TEST_FILE.test(entry.name)) out.push(join(dir, entry.name));
  }
  return out;
}

// True when every use of `name` outside imports is `let x: Name` or `): Name`.
function typeOnly(file, name) {
  const body = read(file).m.replace(/(?<![\w$.])import\b[^;'"()]*?\bfrom\s*(['"])[^'"]*\1/g, '');
  const n = `${name.replaceAll('$', '\\$')}(?![\\w$])`;
  const count = (source) => (body.match(new RegExp(source, 'g')) ?? []).length;
  const all = count(`(?<![\\w$.])${n}`);
  return all > 0 && all === count(`(?:\\b(?:let|var|const)\\s+[\\w$]+\\s*:\\s*${n}|(?<!\\?(?![.:])[^;{}]*)\\)\\s*:\\s*${n}(?=\\s*(?:\\|(?!\\|)|\\{|=>)))`);
}

// The names a test's code takes from `module`, name -> the file that imports it.
function needed(test, module, mocked, onWhole) {
  const names = new Map();
  const seen = new Set([test]);
  const queue = [test];
  while (queue.length > 0) {
    const file = queue.shift();
    for (const edge of imports(file)) {
      const to = resolveSpec(edge.spec, file);
      if (to === module) {
        if (edge.whole) onWhole(file);
        for (const name of edge.names) if (!names.has(name) && !typeOnly(file, name)) names.set(name, file);
      } else if (to && !mocked.has(to) && !seen.has(to)) {
        seen.add(to);
        queue.push(to);
      }
    }
  }
  return names;
}

const USAGE = 'usage: node checks/mock-drift.mjs <folder>';
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) (console.log(USAGE), process.exit(0));
const unknown = args.find((arg) => arg.startsWith('-'));
if (unknown) throw new Error(`unknown option ${unknown}; ${USAGE}`);
const target = args[0] ?? '';
if (!statSync(target, { throwIfNoEntry: false })?.isDirectory()) throw new Error(target ? `${target} is not a folder` : USAGE);
const root = resolve(target);
const rel = (path) => relative(root, path).replaceAll('\\', '/');
const tests = walk(root).sort();
const none = `mock-drift: no *.test.ts or *.spec.ts files under ${target}; refusing to report clean`;
if (tests.length === 0) (console.error(none), process.exit(2));
const [notes, unreadable] = [[], []];
let [checked, found] = [0, 0];

for (const test of tests) {
  try {
    const calls = mocks(test);
    const mocked = new Set(calls.filter((c) => c.kind === 'mock' && c.spec && !c.factory?.keep)
      .map((c) => resolveSpec(c.spec, test)).filter(Boolean));
    for (const call of calls) {
      const note = (text) => notes.push(`${rel(test)} line ${call.line}: ${text}`);
      const module = call.spec && resolveSpec(call.spec, test);
      if (call.kind === 'doMock') note('vi.doMock is not checked');
      else if (call.spec === null) note('vi.mock with a spec that is not a plain string is not checked');
      else if (!call.factory || call.factory.keep) continue;
      else if (call.factory.note) note(`the factory for '${call.spec}' ${call.factory.note}`);
      else if (!module) note(`'${call.spec}' is not a relative path to a file it found`);
      if (call.kind === 'doMock' || !module || !call.factory?.keys) continue;
      checked += 1;
      const whole = (file) => note(`${rel(file)} takes '${call.spec}' whole (namespace or export *); not judged`);
      const types = new Set([...read(module).m.matchAll(/\bexport\s+(?:declare\s+)?(?:type|interface)\s+([\w$]+)/g)]
        .map((hit) => hit[1]));
      const missing = [...needed(test, module, mocked, whole)]
        .filter(([name]) => !call.factory.keys.has(name) && !types.has(name));
      if (missing.length === 0) continue;
      found += 1;
      const list = missing.map(([name, file]) => `${name} (imported by ${rel(file)})`).join(', ');
      console.log(`${rel(test)}:${call.line}: vi.mock('${call.spec}') factory has no ${list}`);
    }
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    unreadable.push(`${rel(test)}: ${error.message}`);
  }
}

for (const text of notes) console.error(`note: ${text}`);
console.error(`mock-drift: ${tests.length} test files, ${checked} factories checked, ${found} with drift`);
for (const text of unreadable) console.error(`could not read: ${text}`);
process.exit(unreadable.length > 0 ? 2 : found > 0 ? 1 : 0);
