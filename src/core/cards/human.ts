// Pure presentation helpers for merge-info entries. Stored control structures stay intact;
// only their owner-facing representation is converted to clear, colloquial Arabic.
type Info = {
  info_name?: string | null;
  info_value?: string | null;
  use_when?: string | null;
  do_not_use_when?: string | null;
  usage_conditions?: string | null;
  use_with_whom?: string | null;
  notes?: string | null;
};

type ParsedJson = { ok: true; value: unknown } | { ok: false };

const looksStructured = (text: string) => /^[\[{]/.test(text.trim());

function parseJson(text: string): ParsedJson {
  if (!looksStructured(text)) return { ok: false };
  try {
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false };
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Turn arrays and stored control objects into readable values; never print raw JSON braces. */
function readable(value: unknown): string {
  if (typeof value === "string") {
    const text = value.trim();
    const parsed = parseJson(text);
    return parsed.ok ? readable(parsed.value) : looksStructured(text) ? "" : text;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map(readable).filter(Boolean).join("، ");
  if (isRecord(value)) return Object.values(value).map(readable).filter(Boolean).join("، ");
  return "";
}

/** Format an executive field without exposing empty []/{} containers or internal key names. */
export function formatExecutiveValue(value: unknown): string {
  if (value == null) return "";
  if (typeof value !== "string") return readable(value);
  const text = value.trim();
  if (!text) return "";
  const parsed = parseJson(text);
  if (!parsed.ok) return looksStructured(text) ? "" : text;
  if (isRecord(parsed.value)) {
    const parts: string[] = [];
    const conditions = readable(parsed.value["conditions"]);
    const controls = readable(parsed.value["controls"]);
    if (conditions) parts.push(`الشروط: ${conditions}`);
    if (controls) parts.push(`الضوابط: ${controls}`);
    if (parts.length) return parts.join("\n");
  }
  return readable(parsed.value);
}

function noteParts(notes: string): string[] {
  const parsed = parseJson(notes);
  if (!parsed.ok) return [];
  if (!isRecord(parsed.value)) {
    const text = readable(parsed.value);
    return text ? [text] : [];
  }
  const data = parsed.value;
  const parts: string[] = [];
  const usageCases = readable(data["usage_cases"]);
  const instructions = readable(data["instructions"]);
  const exceptions = readable(data["exceptions"]);
  const details = readable(data["details"]);
  const humanNotes = readable(data["notes"]);
  if (usageCases) parts.push(`بتتستخدم في: ${usageCases}`);
  if (instructions) parts.push(`المطلوب: ${instructions}`);
  if (exceptions) parts.push(`الاستثناءات: ${exceptions}`);
  if (details) parts.push(`التفاصيل: ${details}`);
  if (humanNotes) parts.push(`ملاحظات: ${humanNotes}`);
  // source_updated_at and classification_status are internal metadata, not a human description.
  return parts;
}

/** A short colloquial explanation, whether notes are owner text or the pipeline's structured data. */
export function humanSummary(i: Info): string {
  const notes = i.notes?.trim() ?? "";
  if (notes && !looksStructured(notes)) return notes;

  const name = i.info_name?.trim() ?? "";
  const value = formatExecutiveValue(i.info_value);
  const parts: string[] = [];
  const base = name && value ? `${name}: ${value}` : name || value;
  if (base) parts.push(base);
  const when = formatExecutiveValue(i.use_when);
  const notWhen = formatExecutiveValue(i.do_not_use_when);
  const conditions = formatExecutiveValue(i.usage_conditions).replace(/\n/g, "، ");
  const audience = formatExecutiveValue(i.use_with_whom);
  if (when) parts.push(`بتتقال لما ${when}`);
  if (notWhen) parts.push(`ومتتقالش لما ${notWhen}`);
  if (conditions) parts.push(`بشرط ${conditions}`);
  if (audience) parts.push(`مع ${audience}`);
  if (notes) parts.push(...noteParts(notes));
  return parts.filter(Boolean).join("، ") || "المعلومة دي لسه محتاجة وصف واضح.";
}

/** Text sent to the card pipeline when the owner rewrites one entry's human text. */
export function reprocessText(i: { info_name: string; info_id: string; section_name: string }, text: string): string {
  return `تعديل على المعلومة الموجودة «${i.info_name}» (المعرّف ${i.info_id}) في قسم «${i.section_name}». الوصف الجديد لها:\n${text.trim()}`;
}
