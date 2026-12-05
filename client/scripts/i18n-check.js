// Compares the English and Hindi resource files: same keys, same array lengths,
// same {{placeholders}} and <tags>. Exits 1 on any mismatch.
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'i18n', 'locales');
const BASE = 'en';
const others = readdirSync(root).filter((d) => d !== BASE);
const problems = [];

const flatten = (obj, prefix = '', out = {}) => {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (Array.isArray(v)) out[key] = { array: v.length, text: v.join(' ') };
    else if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = { text: String(v) };
  }
  return out;
};
const tokens = (s) => [...s.matchAll(/\{\{\s*(\w+)[^}]*\}\}|<\/?(\w+)\s*\/?>/g)].map((m) => m[1] || `<${m[2]}>`).sort().join(',');
// Plural keys: hi may use the same _one/_other split as en; compare on the base key.
const pluralBase = (k) => k.replace(/_(zero|one|two|few|many|other)$/, '');

for (const lng of others) {
  for (const file of readdirSync(join(root, BASE)).filter((f) => f.endsWith('.json'))) {
    const ns = file.replace('.json', '');
    let a, b;
    try {
      a = flatten(JSON.parse(readFileSync(join(root, BASE, file), 'utf8')));
      b = flatten(JSON.parse(readFileSync(join(root, lng, file), 'utf8')));
    } catch (e) {
      problems.push(`${lng}/${file}: ${e.message}`);
      continue;
    }
    const bBases = new Set(Object.keys(b).map(pluralBase));
    const aBases = new Set(Object.keys(a).map(pluralBase));
    for (const k of Object.keys(a)) {
      if (!b[k] && !bBases.has(pluralBase(k))) problems.push(`${lng}:${ns}.${k} missing`);
      else if (b[k]) {
        if (a[k].array !== b[k].array) problems.push(`${lng}:${ns}.${k} array length ${b[k].array} ≠ ${a[k].array}`);
        if (!a[k].array && tokens(a[k].text) !== tokens(b[k].text)) problems.push(`${lng}:${ns}.${k} placeholders differ: [${tokens(b[k].text)}] vs [${tokens(a[k].text)}]`);
        if (!b[k].text.trim()) problems.push(`${lng}:${ns}.${k} is empty`);
      }
    }
    for (const k of Object.keys(b)) if (!a[k] && !aBases.has(pluralBase(k))) problems.push(`${lng}:${ns}.${k} not in ${BASE} (stale?)`);
  }
}

if (problems.length) {
  console.error(`i18n:check found ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`i18n:check OK — ${others.join(', ')} match ${BASE}.`);
