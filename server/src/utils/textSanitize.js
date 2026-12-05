/**
 * Unicode hygiene for user and admin text (ARCHITECTURE.md §15.6):
 * NFC-normalise, strip control and zero-width characters EXCEPT ZWJ/ZWNJ
 * (U+200D / U+200C), which Devanagari needs, and collapse whitespace.
 */
// C0/C1 controls (except tab/newline), ZWSP, word joiner, BOM, bidi marks/overrides, soft hyphen
const STRIP = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F­​‎‏‪-‮⁠-⁤﻿]/g;

export function cleanText(value, { multiline = false } = {}) {
  if (value == null) return value;
  let s = String(value).normalize('NFC').replace(STRIP, '');
  s = multiline ? s.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n') : s.replace(/\s+/g, ' ');
  return s.trim();
}

export const cleanMultiline = (v) => cleanText(v, { multiline: true });
