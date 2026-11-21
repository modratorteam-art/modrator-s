// Knowledge-development assistant: pure rules (tested). The AI only decides; the server validates and executes.
// Stage 1 sees ids/titles/field names only; Stage 2 gets just the requested fields; proposals never touch
// official tables until the owner approves (knowledge_apply_proposal).
import { policyAllowed } from "@/core/policies";

// Only types the live reply engine reads through the registry (guidance cards, account policies), so every
// approved change actually reaches customers. Rules/FAQs become guidance cards.
export type KnowledgeType = "guidance" | "policy";
export type BusinessSystem = "ecommerce" | "services";

/** Editable fields per source type, exactly as the DB's knowledge_row/knowledge_write handle them. */
export const KNOWLEDGE_TYPES: Record<KnowledgeType, { name: string; fields: Record<string, string> }> = {
  guidance: { name: "بطاقة توجيه", fields: { title: "الحالة التي تستدعي التصرف", description: "ما يجب فعله", dont_text: "ما لا يجب فعله", resolve_text: "فك التعارض", item_ids: "المنتجات المرتبطة", status: "الحالة" } },
  policy: { name: "سياسة", fields: { policy_key: "نوع السياسة", title: "العنوان", content: "نص السياسة", active: "مفعلة" } },
};
export const MAX_NEEDS = 10;
/** Safety cap on index→retrieve cycles per owner message (the AI stops earlier when it has enough). */
export const MAX_ROUNDS = 4;

export interface IndexEntry { source_type: KnowledgeType; source_id: string; title: string }
export interface KnowledgeIndex { types: { source_type: KnowledgeType; name: string; fields: { id: string; name: string }[] }[]; sources: IndexEntry[] }

/** Stage-1 index: types, field names and source titles/ids — never stored contents. */
export function buildKnowledgeIndex(sources: IndexEntry[]): KnowledgeIndex {
  return {
    types: (Object.keys(KNOWLEDGE_TYPES) as KnowledgeType[]).map((t) => ({ source_type: t, name: KNOWLEDGE_TYPES[t].name, fields: Object.entries(KNOWLEDGE_TYPES[t].fields).map(([id, name]) => ({ id, name })) })),
    sources: sources.map((s) => ({ source_type: s.source_type, source_id: s.source_id, title: s.title.slice(0, 160) })),
  };
}

const isType = (x: unknown): x is KnowledgeType => typeof x === "string" && x in KNOWLEDGE_TYPES;
const obj = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? x as Record<string, unknown> : {});

export interface Need { source_type: KnowledgeType; source_id: string; fields: string[] }
/** Accepts only ids that exist in this store's index and fields of that type; caps the count. */
export function validateNeeds(raw: unknown, index: KnowledgeIndex): { accepted: Need[]; rejected: string[] } {
  const list = Array.isArray(raw) ? raw : [];
  const accepted: Need[] = [], rejected: string[] = [];
  for (const r0 of list) {
    const r = obj(r0);
    const src = index.sources.find((s) => s.source_id === r["source_id"] && s.source_type === r["source_type"]);
    if (!src) { rejected.push(`مصدر غير معروف: ${String(r["source_id"])}`); continue; }
    const allowed = Object.keys(KNOWLEDGE_TYPES[src.source_type].fields);
    const asked = Array.isArray(r["fields"]) ? (r["fields"] as unknown[]).filter((f): f is string => typeof f === "string") : [];
    const fields = asked.length ? asked.filter((f) => allowed.includes(f)) : allowed;
    if (!fields.length) { rejected.push(`خانات غير معروفة في ${src.source_id}`); continue; }
    if (accepted.length >= MAX_NEEDS) { rejected.push("تجاوز الحد الأقصى للطلبات"); continue; }
    if (!accepted.some((a) => a.source_id === src.source_id)) accepted.push({ source_type: src.source_type, source_id: src.source_id, fields });
  }
  return { accepted, rejected };
}

export type FactNature = "confirmed" | "system" | "inferred" | "incomplete";
export interface Fact { text: string; nature: FactNature }
export interface Proposal { action_type: "create" | "update" | "deprecate"; source_type: KnowledgeType; record_id: string | null; payload: Record<string, unknown>; facts: Fact[]; reason: string; impact: string }

/** Turns the AI's proposal into a safe one, or explains why it was dropped.
 *  Only owner-confirmed (or system) facts may become an operating rule; inferences alone never do. */
export function validateProposal(raw: unknown, index: KnowledgeIndex, system: BusinessSystem): { ok: true; proposal: Proposal } | { ok: false; error: string } {
  const r = obj(raw);
  const action = r["action_type"];
  if (action !== "create" && action !== "update" && action !== "deprecate") return { ok: false, error: "نوع تغيير غير مدعوم" };
  if (!isType(r["source_type"])) return { ok: false, error: "نوع مصدر غير مدعوم" };
  const type = r["source_type"];
  const facts: Fact[] = (Array.isArray(r["facts"]) ? r["facts"] : []).map((f) => obj(f)).filter((f) => typeof f["text"] === "string")
    .map((f) => ({ text: String(f["text"]).slice(0, 500), nature: (["confirmed", "system", "inferred", "incomplete"].includes(String(f["nature"])) ? f["nature"] : "inferred") as FactNature }));
  if (!facts.some((f) => f.nature === "confirmed" || f.nature === "system")) return { ok: false, error: "لا توجد معلومة أكدها صاحب المتجر" };
  let record: string | null = null;
  if (action !== "create") {
    const s = index.sources.find((x) => x.source_id === r["record_id"] && x.source_type === type);
    if (!s) return { ok: false, error: "المصدر المطلوب تعديله غير موجود في هذا المتجر" };
    record = s.source_id;
  }
  const allowed = Object.keys(KNOWLEDGE_TYPES[type].fields);
  const payload: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj(r["payload"]))) if (allowed.includes(k) && v !== undefined && v !== null) payload[k] = v;
  if (action !== "deprecate" && !Object.keys(payload).length) return { ok: false, error: "المقترح لا يحتوي على تغييرات" };
  if (type === "policy" && action !== "update") {
    if (action === "create" && (typeof payload["policy_key"] !== "string" || !policyAllowed(system, payload["policy_key"] as string))) return { ok: false, error: "هذه السياسة لا تخص نوع حسابك" };
  }
  if (type === "policy" && action === "update") delete payload["policy_key"];
  if (action === "create" && type === "guidance" && !(typeof payload["title"] === "string" && (payload["title"] as string).trim())) return { ok: false, error: "البطاقة تحتاج عنوانًا" };
  return { ok: true, proposal: { action_type: action, source_type: type, record_id: record, payload, facts, reason: String(r["reason"] ?? "").slice(0, 1000), impact: String(r["impact"] ?? "").slice(0, 1000) } };
}

export type Step = { kind: "need_data"; needs: unknown } | { kind: "answer"; message: string; proposals: unknown[] };
/** One AI turn: either ask the system for data by id, or answer the owner (question/notice) with optional proposals. */
export function parseStep(raw: unknown): Step {
  const r = obj(raw);
  if (Array.isArray(r["needed_sources"]) && r["needed_sources"].length) return { kind: "need_data", needs: r["needed_sources"] };
  const message = typeof r["message"] === "string" && r["message"].trim() ? r["message"].trim().slice(0, 4000) : "معلش، ما قدرتش أفهم قصدك كويس. ممكن توضح أكتر؟";
  return { kind: "answer", message, proposals: Array.isArray(r["proposals"]) ? r["proposals"].slice(0, 5) : [] };
}

/** The base snapshot a proposal is checked against at approval: only the keys it changes. */
export function baseSnapshot(current: Record<string, unknown> | null, payload: Record<string, unknown>): Record<string, unknown> | null {
  if (!current) return null;
  const keys = Object.keys(payload).length ? Object.keys(payload) : Object.keys(current);
  return Object.fromEntries(keys.filter((k) => k in current).map((k) => [k, current[k]]));
}

/** Field-level differences for the review screen (owner-readable names). */
export function diffFields(type: KnowledgeType, before: Record<string, unknown> | null, after: Record<string, unknown>): { field: string; name: string; before: string; after: string }[] {
  const show = (v: unknown) => v == null ? "" : Array.isArray(v) ? v.join("، ") : typeof v === "boolean" ? (v ? "نعم" : "لا") : String(v);
  return Object.keys(after).filter((k) => show(before?.[k]) !== show(after[k]))
    .map((k) => ({ field: k, name: KNOWLEDGE_TYPES[type].fields[k] ?? k, before: show(before?.[k]), after: show(after[k]) }));
}

/** Operational topics that open an assistant thread: one thread per origin (deduped by origin_ref). */
export interface OperationalTopic { origin_ref: string; title: string; question: string; context: Record<string, unknown> }
export function heldDraftTopic(d: { id: string; question: string; reason: string | null; itemName: string | null }): OperationalTopic {
  const q = d.question.trim().slice(0, 300);
  return {
    origin_ref: `draft:${d.id}`,
    title: `سؤال عميل ما لقيناش له رد: ${q.slice(0, 60)}`,
    question: `عميل سأل: «${q}»${d.itemName ? ` عن «${d.itemName}»` : ""} وما كانش عندنا معلومة نرد بيها. تحب نرد على السؤال ده إزاي المرة الجاية؟`,
    context: { kind: "unanswered", draft_id: d.id, question: q, reason: d.reason, item: d.itemName },
  };
}
export function conflictTopic(c: { id: string; question: string; a: string; b: string }): OperationalTopic {
  return {
    origin_ref: `conflict:${c.id}`,
    title: `تعارض في المعلومات: ${c.question.slice(0, 60)}`,
    question: `لقينا معلومتين مختلفين لنفس الموقف: «${c.a.slice(0, 200)}» و«${c.b.slice(0, 200)}». أنهي واحدة الصح؟`,
    context: { kind: "conflict", decision_id: c.id, question: c.question, a: c.a, b: c.b },
  };
}
