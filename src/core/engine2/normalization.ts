/**
 * Pure, central normalization of AI extractor output before any validation.
 * Fixes only safe form differences (spacing, separators, key spelling, empty markers);
 * never guesses: ambiguous keys and conflicting duplicates become "unknown" and are reported.
 */
export const UNKNOWN = 'غير محدد';
export type ExtractionStatus = 'ok' | 'corrected' | 'partial' | 'failed';
export interface NormalizationReport {
  corrections: string[];      // what was changed and why
  unknown_keys: string[];     // keys the AI sent that match no field (ignored)
  missing: string[];          // expected fields absent → UNKNOWN
  conflicts: string[];        // duplicate keys with different values → UNKNOWN
  rejected_values: string[];  // classification values not in the approved list
}
const EMPTY = new Set(['', 'null', 'undefined', 'none', 'n/a', 'na', '-', '—', 'غير محدد', 'غير معروف', 'لا يوجد', 'غير متوفر', 'غير مذكور', 'لا شيء']);

/** Canonical comparison form: trims, removes tatweel/diacritics/punctuation, unifies common Arabic letter variants. */
export function canonical(s: string): string {
  return s.normalize('NFKC').toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
    .replace(/[_\-.:"'«»()[\]]/g, ' ').replace(/\s+/g, ' ').trim();
}
export function isEmptyValue(v: unknown): boolean {
  if (v === null || v === undefined) return true;
  if (Array.isArray(v)) return v.every(isEmptyValue);
  return typeof v === 'string' && EMPTY.has(canonical(v));
}
/** Turns any JSON value into one clean text value; missing markers become UNKNOWN. */
export function valueText(v: unknown): string {
  if (isEmptyValue(v)) return UNKNOWN;
  if (typeof v === 'string') return v.replace(/\s+/g, ' ').trim();
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) return v.filter(x => !isEmptyValue(x)).map(valueText).join('، ');
  return JSON.stringify(v);
}
/** Splits a multi-choice value on Arabic/English commas and semicolons, trims and dedupes. */
export function splitChoices(value: string): string[] {
  const seen = new Set<string>(); const out: string[] = [];
  for (const part of value.split(/[,،;؛\n|]/)) {
    const v = part.replace(/\s+/g, ' ').trim();
    if (!v || isEmptyValue(v) || seen.has(canonical(v))) continue;
    seen.add(canonical(v)); out.push(v);
  }
  return out;
}
/** Keeps approved labels (written exactly as registered), isolates the rest. */
export function normalizeChoices(value: string, labels: string[]): { value: string; rejected: string[] } {
  const byCanon = new Map<string, string[]>();
  for (const l of labels) byCanon.set(canonical(l), [...(byCanon.get(canonical(l)) ?? []), l]);
  const accepted: string[] = []; const rejected: string[] = [];
  const whole = byCanon.get(canonical(value));
  const parts = whole?.length === 1 ? [value] : splitChoices(value);
  for (const p of parts) {
    const m = byCanon.get(canonical(p));
    if (m?.length === 1) { if (!accepted.includes(m[0]!)) accepted.push(m[0]!); } else rejected.push(p);
  }
  return { value: accepted.length ? accepted.join('، ') : UNKNOWN, rejected };
}
/**
 * Maps raw AI keys onto the expected field names by canonical form (plus optional aliases).
 * A raw key matching several fields is ignored; duplicates with different values become UNKNOWN.
 */
export function normalizeFields(raw: unknown, fields: string[], aliases: Record<string, string> = {}): { values: Record<string, string>; report: NormalizationReport } {
  const report: NormalizationReport = { corrections: [], unknown_keys: [], missing: [], conflicts: [], rejected_values: [] };
  const obj = unwrap(raw, fields);
  const index = new Map<string, string[]>();
  const add = (k: string, f: string) => index.set(canonical(k), [...new Set([...(index.get(canonical(k)) ?? []), f])]);
  for (const f of fields) add(f, f);
  for (const [a, f] of Object.entries(aliases)) if (fields.includes(f)) add(a, f);
  const found = new Map<string, string[]>();
  const rawFirst = new Map<string, unknown>();
  for (const [key, v] of Object.entries(obj)) {
    const targets = index.get(canonical(key)) ?? [];
    if (targets.length !== 1) { report.unknown_keys.push(key); continue; }
    const f = targets[0]!;
    if (key !== f) report.corrections.push(`المفتاح «${key}» → «${f}»`);
    found.set(f, [...(found.get(f) ?? []), valueText(v)]);
    if (!rawFirst.has(f)) rawFirst.set(f, v);
  }
  const values: Record<string, string> = {};
  for (const f of fields) {
    const got = found.get(f);
    if (!got) { values[f] = UNKNOWN; report.missing.push(f); continue; }
    const known = [...new Set(got.filter(x => x !== UNKNOWN))];
    if (known.length > 1) { values[f] = UNKNOWN; report.conflicts.push(f); continue; }
    values[f] = known[0] ?? UNKNOWN;
    const first = rawFirst.get(f);
    if (!(typeof first === 'string' && (first === values[f] || (isEmptyValue(first) && values[f] === UNKNOWN && first.trim() === UNKNOWN)))) report.corrections.push(`تنسيق قيمة «${f}»`);
  }
  return { values, report };
}
/** Accepts `{fields}` or a single wrapper like `{result: {fields}}` / `[ {fields} ]`; anything else is unreadable. */
function unwrap(raw: unknown, fields: string[]): Record<string, unknown> {
  let v = raw;
  if (Array.isArray(v) && v.length === 1) v = v[0];
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new UnreadableOutput('مخرجات AI ليست كائن JSON');
  const o = v as Record<string, unknown>;
  const keys = Object.keys(o);
  const fieldSet = new Set(fields.map(canonical));
  if (keys.length === 1 && !fieldSet.has(canonical(keys[0]!)) && o[keys[0]!] && typeof o[keys[0]!] === 'object' && !Array.isArray(o[keys[0]!])) return o[keys[0]!] as Record<string, unknown>;
  return o;
}
export class UnreadableOutput extends Error {}
export function statusOf(r: NormalizationReport, fields: number): ExtractionStatus {
  if (r.missing.length + r.conflicts.length >= fields) return 'failed';
  if (r.missing.length || r.conflicts.length || r.rejected_values.length) return 'partial';
  return r.corrections.length || r.unknown_keys.length ? 'corrected' : 'ok';
}
