// Pure helpers for the guidance-card processing pipeline (stages 3 → 4 → 5 → 6). No I/O here.

export const INFO_FIELDS = [
  "section_name", "section_id", "subsection_name", "subsection_id", "info_name", "info_id", "info_value",
  "use_when", "do_not_use_when", "usage_conditions", "use_with_whom", "do_not_use_with_whom", "priority", "status", "source_method", "notes",
] as const;
export type InfoField = (typeof INFO_FIELDS)[number];
export type InfoItem = Record<InfoField, string> & { updated_at?: string; classification_status?: string };
export interface ExistingEntry extends Record<InfoField, string> { id: string; updated_at?: string }
export interface IndexRef { section_id: string; section_name: string; subsection_id: string; subsection_name: string; info_id: string; info_name: string }
export type DecisionKind = "create" | "update" | "ignore" | "conflict" | "review";
export interface Decision { index: number; type: string; kind: DecisionKind; target_id: string | null; changes: Partial<Record<InfoField, string>>; reason: string; match: string }

const s = (v: unknown) => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/** Index of existing info: names and ids only, never values (input to stage 3). */
export function indexOf(entries: ExistingEntry[]): IndexRef[] {
  return entries.map((e) => ({ section_id: e.section_id, section_name: e.section_name, subsection_id: e.subsection_id, subsection_name: e.subsection_name, info_id: e.info_id, info_name: e.info_name }));
}

export function normalizeItem(raw: any): InfoItem {
  const o: any = {};
  for (const f of INFO_FIELDS) o[f] = s(raw?.[f]);
  if (o.status !== "inactive") o.status = "active";
  if (!o.source_method) o.source_method = "ثابتة";
  if (s(raw?.updated_at)) o.updated_at = s(raw.updated_at);
  return o as InfoItem;
}

export function parseClassified(raw: Record<string, unknown>): { items: InfoItem[]; requests: Partial<IndexRef>[] } {
  return {
    items: arr(raw["new_information"] ?? raw["new_info"]).map(classifiedItem),
    requests: arr(raw["related_information_requests"] ?? raw["related_requests"]).map((r) => ({ section_id: s(r?.section_id), section_name: s(r?.section_name), subsection_id: s(r?.subsection_id), subsection_name: s(r?.subsection_name), info_id: s(r?.information_id ?? r?.info_id), info_name: s(r?.information_name ?? r?.info_name) })),
  };
}

// Adapt the owner's nested JSON to storage fields; preserve structured controls as JSON, never summarize them.
const textValue = (v: unknown): string => v == null ? "" : typeof v === "object" ? JSON.stringify(v) : s(v);
function storageFields(raw: any): Partial<Record<InfoField, string>> {
  const out: Partial<Record<InfoField, string>> = {};
  const put = (field: InfoField, value: unknown) => { if (value !== undefined) out[field] = textValue(value); };
  for (const f of INFO_FIELDS) put(f, raw?.[f]);
  put("info_id", raw?.information_id ?? raw?.info_id);
  put("info_name", raw?.information_name ?? raw?.info_name);
  put("info_value", raw?.value ?? raw?.info_value);
  put("use_when", raw?.usage_controls?.when_to_use);
  put("do_not_use_when", raw?.usage_controls?.when_not_to_use);
  if (raw?.usage_controls) put("usage_conditions", { conditions: raw.usage_controls.conditions ?? [], controls: raw.usage_controls.controls ?? [] });
  put("use_with_whom", raw?.target_audience?.use_with);
  put("do_not_use_with_whom", raw?.target_audience?.do_not_use_with);
  for (const f of ["priority", "status", "source_method"] as const) put(f, raw?.settings?.[f]);
  const extra: Record<string, unknown> = {};
  for (const f of ["notes", "usage_cases", "instructions", "exceptions", "details"] as const) if (raw?.[f] !== undefined) extra[f] = raw[f];
  if (raw?.settings?.updated_at !== undefined) extra["source_updated_at"] = raw.settings.updated_at;
  if (raw?.classification_status !== undefined) extra["classification_status"] = raw.classification_status;
  if (Object.keys(extra).some((f) => f !== "notes") || typeof raw?.notes === "object") put("notes", extra);
  return out;
}
function classifiedItem(raw: any): InfoItem {
  const item = normalizeItem(storageFields(raw));
  if (s(raw?.classification_status)) item.classification_status = s(raw.classification_status);
  return item;
}

/** STAGE 4 — match file: new info + the old entries stage 3 asked for (by info id, else by section/subsection + name). */
export function buildMatchFile(items: InfoItem[], requests: Partial<IndexRef>[], entries: ExistingEntry[]) {
  const picked = new Map<string, ExistingEntry>();
  for (const r of requests) {
    for (const e of entries) {
      const hit = (!r.section_id || e.section_id === r.section_id)
        && (!r.subsection_id || e.subsection_id === r.subsection_id)
        && (r.info_id ? e.info_id === r.info_id : r.info_name ? e.info_name === r.info_name : !!(r.section_id || r.subsection_id));
      if (hit) picked.set(e.id, e);
    }
  }
  return { new_info: items.map((it, index) => ({ index, ...it })), related_old_info: [...picked.values()] };
}

const KIND: Record<string, DecisionKind> = { create: "create", update: "update", ignore: "ignore", conflict: "conflict", review: "review" };
export function parseDecisions(raw: Record<string, unknown>, count: number, items: InfoItem[] = []): Decision[] {
  const native = Array.isArray(raw["matching_results"]);
  const out = arr(raw["matching_results"] ?? raw["decisions"]).map((d): Decision => {
    if (native) {
      const identity = d?.new_information;
      const candidates = items.map((item, index) => ({ item, index })).filter(({ item }) =>
        s(identity?.information_id) ? item.info_id === s(identity.information_id) :
        !!s(identity?.information_name) && item.info_name === s(identity.information_name)
        && (!s(identity?.section_id) || item.section_id === s(identity.section_id))
        && (!s(identity?.value) || item.info_value === s(identity.value)));
      const action = s(d?.decision?.action);
      return { index: candidates.length === 1 ? candidates[0]?.index ?? -1 : -1,
        type: s(d?.information_type), kind: action === "create_conflict" ? "conflict" : action === "request_review" ? "review" : KIND[action] ?? "review",
        target_id: s(d?.decision?.target_information_id ?? d?.execution_data?.target_information_id) || null,
        changes: storageFields(d?.execution_data?.update_data), reason: s(d?.decision?.reason), match: textValue(d?.matching_result) };
    }
    const changes: Partial<Record<InfoField, string>> = {};
    for (const f of INFO_FIELDS) if (d?.changes && d.changes[f] != null) changes[f] = s(d.changes[f]);
    return { index: Number(d?.index), type: s(d?.type), kind: KIND[s(d?.decision)] ?? "review", target_id: s(d?.target_id) || null, changes, reason: s(d?.execution_note) || s(d?.reason), match: s(d?.match) };
  }).filter((d) => Number.isInteger(d.index) && d.index >= 0 && d.index < count);
  // Every new item gets exactly one decision; missing ones go to review instead of being silently dropped.
  const seen = new Set<number>();
  const res = out.filter((d) => (seen.has(d.index) ? false : (seen.add(d.index), true))).map((d) =>
    out.filter((other) => other.index === d.index).length > 1
      ? { ...d, kind: "review" as const, reason: "صدرت قرارات متعددة لنفس المعلومة؛ تحتاج إلى مراجعة" } : d);
  for (let i = 0; i < count; i++) if (!seen.has(i)) res.push({ index: i, type: "غير محدد", kind: "review", target_id: null, changes: {}, reason: "لم يصدر قرار لهذه المعلومة", match: "" });
  return res.sort((a, b) => a.index - b.index);
}

/** STAGE 6 pre-check: a decision that targets an old entry must target one present in the match file. */
export function validateDecision(d: Decision, item: InfoItem | undefined, related: ExistingEntry[]): string | null {
  if (!item) return "المعلومة الجديدة غير موجودة في ملف المطابقة";
  if (d.kind === "create") return item.info_name && item.info_value && item.section_name && item.section_id && item.info_id ? null : "بيانات المعلومة الجديدة ناقصة (القسم أو الاسم أو القيمة أو المعرفات)";
  if (d.kind === "update" || d.kind === "ignore" || (d.kind === "conflict" && d.target_id)) {
    if (!d.target_id) return "لم يحدد معرف المعلومة القديمة";
    if (!related.some((e) => e.id === d.target_id || e.info_id === d.target_id)) return "المعلومة القديمة المستهدفة ليست ضمن المعلومات المستدعاة";
    if (d.kind === "update" && !Object.keys(d.changes).length) return "لم تحدد القيم المطلوب تحديثها";
    if (d.changes.status && !["active", "inactive"].includes(d.changes.status)) return "حالة المعلومة غير صحيحة";
    if (d.kind === "update" && ["section_name", "section_id", "info_name", "info_id", "info_value"].some((f) => f in d.changes && !d.changes[f as InfoField])) return "التحديث يحذف بيانات إلزامية";
  }
  return null;
}

export const slugId = (name: string) => name.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "").slice(0, 60) || "info";
