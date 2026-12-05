/** Formula-injection guard for CSV/Excel exports (ARCHITECTURE.md §9). */
export function csvSafeCell(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (!s) return '';
  const first = s[0];
  if (first === '=' || first === '+' || first === '-' || first === '@' || first === '\t' || first === '\r') {
    return `'${s}`;
  }
  return s;
}

export function withUtf8Bom(csvText) {
  const s = String(csvText || '');
  return s.startsWith('\uFEFF') ? s : `\uFEFF${s}`;
}
