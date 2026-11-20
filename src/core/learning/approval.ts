// Approve pipeline for manual learning (pure orchestration; all I/O goes through ports).
// One approval: save the answer in its official place → internal AI decides whether a form field is needed →
// create that field → send the reply to the customer → resume automatic replies.
import { FIELD_TYPES, generateFieldKey, normalizeFieldValue, type FieldType } from "@/core/registry/fields";
import { resolveConflict, type ConflictChoice, type LearnSection } from "./index";

/** Form scope whose per-record values can hold a learned answer, per learning section. */
export type ValueScope = "item" | "variant" | "customer" | "order";
export const SECTION_FIELD_SCOPE: Partial<Record<LearnSection, ValueScope>> = { product: "item", variant: "variant", customer: "customer", order: "order" };

export interface FieldRef { id: string; label: string; scope: string; active: boolean; data_type: string }

/** Find the active form field matching an attribute label («الحجم» ≈ «حجم المنتج»). */
export function matchField<F extends { id: string; label: string; scope: string; active: boolean }>(fields: F[], attribute: string | null, scope: string = "item"): F | null {
  if (!attribute) return null;
  const core = attribute.trim().replace(/^ال/, "");
  if (core.length < 2) return null;
  return fields.find((f) => f.scope === scope && f.active && f.label.includes(core)) ?? null;
}

/** Internal AI verdict about the form template, validated against the real fields. */
export type FieldVerdict =
  | { action: "use_existing"; fieldId: string; value: string | null }
  | { action: "create"; label: string; dataType: FieldType; value: string | null }
  | { action: "none" };

export function parseFieldVerdict(raw: unknown, fields: FieldRef[], scope: ValueScope): FieldVerdict {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const value = typeof r["value"] === "string" && r["value"].trim() ? r["value"].trim().slice(0, 2000) : null;
  if (r["action"] === "use_existing") {
    const f = fields.find((x) => x.id === r["field_id"] && x.scope === scope && x.active);
    return f ? { action: "use_existing", fieldId: f.id, value } : { action: "none" };
  }
  if (r["action"] === "create") {
    const label = typeof r["label"] === "string" ? r["label"].trim().slice(0, 60) : "";
    if (label.length < 2) return { action: "none" };
    // Never duplicate a field that already exists under the same name.
    const dup = fields.find((x) => x.scope === scope && x.label.trim() === label);
    if (dup) return dup.active ? { action: "use_existing", fieldId: dup.id, value } : { action: "none" };
    const t = String(r["data_type"] ?? "text");
    return { action: "create", label, dataType: (FIELD_TYPES as readonly string[]).includes(t) ? (t as FieldType) : "text", value };
  }
  return { action: "none" };
}

/** Used only when the internal AI is unavailable: a detected attribute still becomes a text field. */
export function fallbackVerdict(attribute: string | null, fields: FieldRef[], scope: ValueScope): FieldVerdict {
  if (!attribute) return { action: "none" };
  const m = matchField(fields, attribute, scope);
  return m ? { action: "use_existing", fieldId: m.id, value: null } : { action: "create", label: attribute, dataType: "text", value: null };
}

export type Target =
  | { kind: "field_value"; scope: ValueScope; ownerId: string; fieldId: string; fieldLabel: string }
  | { kind: "item_knowledge"; itemId: string; title: string }
  | { kind: "variant_notes"; variantId: string }
  | { kind: "customer_notes"; customerId: string }
  | { kind: "workspace_knowledge"; title: string; ruleKind: "faq" | "rule" };

export interface ApprovalContext {
  question: string; conversationId: string; customerId: string | null; orderId: string | null; itemName: string | null; attribute: string | null;
}
export interface ApprovalInput {
  draftId: string; section: Exclude<LearnSection, "guidance">; title: string; body: string;
  itemId?: string | null | undefined; variantId?: string | null | undefined; choice?: ConflictChoice | null | undefined; fieldId?: string | null | undefined;
  /** Owner-written: when this answer applies, and how a conflict with existing data is resolved. */
  conditions?: string | null | undefined; resolution?: string | null | undefined;
  /** Guidance-card form fields: every approval also becomes a guidance card. */
  dontText?: string | null | undefined; itemIds?: string[] | null | undefined;
}

export interface GuidanceCardDef { title: string; description: string; item_ids: string[]; dont_text: string; resolve_text: string | null }
/** The guidance card created alongside every manual approval (same form as the guidance screen). */
export function guidanceCardFor(input: ApprovalInput, question: string): GuidanceCardDef {
  const ids = [...new Set([...(input.itemIds ?? []), ...(input.itemId ? [input.itemId] : [])])];
  return { title: (input.title.trim() || question).slice(0, 300), description: withOwnerRules(input.body, input.conditions, null), item_ids: ids, dont_text: input.dontText?.trim() ?? "", resolve_text: input.resolution?.trim() || null };
}

/** Knowledge text saved with the owner's activation conditions and conflict resolution so the engine reads them with the answer. */
export function withOwnerRules(value: string, conditions?: string | null, resolution?: string | null): string {
  const c = conditions?.trim(), r = resolution?.trim();
  return [value.trim(), c ? `ضوابط التفعيل: ${c}` : "", r ? `فك التعارض: ${r}` : ""].filter(Boolean).join("\n");
}
export interface ApprovalPorts {
  load(draftId: string): Promise<ApprovalContext>;
  fields(scope: ValueScope): Promise<FieldRef[]>;
  /** Internal AI evaluation; returns raw JSON or null when the AI is unavailable/failed. */
  judgeField(a: { question: string; answer: string; scope: ValueScope; itemName: string | null; fields: FieldRef[] }): Promise<unknown | null>;
  createField(def: { scope: ValueScope; field_key: string; label: string; data_type: FieldType; description: string }): Promise<string>;
  existing(t: Target): Promise<string | null>;
  save(t: Target, value: string): Promise<void>;
  deliver(draftId: string, body: string): Promise<{ status: string; error?: string | null }>;
  resume(conversationId: string): Promise<void>;
  createGuidanceCard?(card: GuidanceCardDef): Promise<string>;
  /** Internal AI: picks the learning section; null when unavailable. */
  judgeSection?(a: { question: string; answer: string; itemName: string | null }): Promise<unknown | null>;
}
export type ApprovalResult =
  | { status: "conflict"; existing: string; fieldId: string | null }
  | { status: "done"; target: Target; fieldCreated: { id: string; label: string } | null; aiUsed: boolean; delivery: string; deliveryError: string | null; delivered: boolean; resumed: boolean; guidanceCardId: string | null };

/** Delivery outcomes that mean the customer got (or will get) the reply. */
export const DELIVERED_STATES = ["simulated", "pending", "sending", "retry", "accepted", "sent", "delivered", "read"];

function knowledgeTarget(input: ApprovalInput, ctx: ApprovalContext): Target {
  const title = input.title.trim() || ctx.question;
  if (input.section === "product") {
    if (!input.itemId) throw new Error("اختر المنتج المرتبط");
    return { kind: "item_knowledge", itemId: input.itemId, title };
  }
  if (input.section === "variant") {
    if (!input.variantId) throw new Error("اختر المتغير المرتبط");
    return { kind: "variant_notes", variantId: input.variantId };
  }
  if (input.section === "customer") {
    if (!ctx.customerId) throw new Error("لا يوجد عميل مرتبط بهذه المحادثة");
    return { kind: "customer_notes", customerId: ctx.customerId };
  }
  return { kind: "workspace_knowledge", title, ruleKind: input.section === "order" ? "rule" : "faq" };
}

function ownerFor(input: ApprovalInput, ctx: ApprovalContext, scope: ValueScope): string | null {
  return scope === "item" ? input.itemId ?? null : scope === "variant" ? input.variantId ?? null : scope === "customer" ? ctx.customerId : ctx.orderId;
}

export async function runApproval(ports: ApprovalPorts, input: ApprovalInput): Promise<ApprovalResult> {
  const body = input.body.trim();
  if (!body) throw new Error("اكتب الرد قبل الاعتماد");
  const ctx = await ports.load(input.draftId);
  const scope = SECTION_FIELD_SCOPE[input.section];
  const ownerId = scope ? ownerFor(input, ctx, scope) : null;

  // 1) Decide where the answer lives: an existing field, a new field (internal AI), or the section's knowledge.
  let verdict: FieldVerdict = { action: "none" };
  let fields: FieldRef[] = [];
  let aiUsed = false;
  if (scope && ownerId) {
    fields = await ports.fields(scope);
    const chosen = input.fieldId ? fields.find((f) => f.id === input.fieldId && f.active) : null;
    const matched = chosen ?? matchField(fields, ctx.attribute, scope);
    if (matched) verdict = { action: "use_existing", fieldId: matched.id, value: null };
    else {
      const raw = await ports.judgeField({ question: ctx.question, answer: body, scope, itemName: ctx.itemName, fields: fields.filter((f) => f.active) });
      aiUsed = raw !== null;
      verdict = raw !== null ? parseFieldVerdict(raw, fields, scope) : fallbackVerdict(ctx.attribute, fields, scope);
    }
  }

  let target: Target;
  let value = body;
  let pendingField: { label: string; dataType: FieldType } | null = null;
  if (verdict.action === "use_existing") {
    const f = fields.find((x) => x.id === verdict.fieldId)!;
    const n = normalizeFieldValue(f.data_type, verdict.value ?? body);
    if (!n.ok) throw new Error(`«${f.label}»: ${n.error}`);
    value = n.value;
    target = { kind: "field_value", scope: scope!, ownerId: ownerId!, fieldId: f.id, fieldLabel: f.label };
  } else if (verdict.action === "create") {
    let dataType = verdict.dataType;
    let n = normalizeFieldValue(dataType, verdict.value ?? body);
    if (!n.ok) { dataType = "text"; n = normalizeFieldValue("text", verdict.value ?? body); }
    value = n.ok ? n.value : body;
    pendingField = { label: verdict.label, dataType };
    target = { kind: "field_value", scope: scope!, ownerId: ownerId!, fieldId: "", fieldLabel: verdict.label };
  } else target = knowledgeTarget(input, ctx);

  // 2) Never overwrite silently: an existing official value needs the owner's choice.
  if (!pendingField) {
    const cur = await ports.existing(target);
    if (cur && !input.choice) return { status: "conflict", existing: cur, fieldId: target.kind === "field_value" ? target.fieldId : null };
    if (cur && !input.resolution?.trim()) throw new Error("اكتب طريقة فك التعارض");
    if (cur) value = resolveConflict(cur, value, input.choice!);
  }
  // Typed form fields keep their plain value; knowledge text carries the owner's rules.
  if (target.kind !== "field_value") value = withOwnerRules(value, input.conditions, input.resolution);

  // 3) Create the field the AI asked for (key always generated), then 4) save the value.
  let fieldCreated: { id: string; label: string } | null = null;
  if (pendingField && target.kind === "field_value") {
    const id = await ports.createField({ scope: target.scope, field_key: generateFieldKey(), label: pendingField.label, data_type: pendingField.dataType, description: `أُنشئت تلقائيًا من التعلم اليدوي: «${ctx.question.slice(0, 120)}»` });
    fieldCreated = { id, label: pendingField.label };
    target = { ...target, fieldId: id };
  }
  await ports.save(target, value);
  const guidanceCardId = ports.createGuidanceCard ? await ports.createGuidanceCard(guidanceCardFor(input, ctx.question)) : null;

  // 5) Send the approved reply, then 6) reopen automatic replies — only once the customer actually got it.
  let delivery: { status: string; error?: string | null };
  try { delivery = await ports.deliver(input.draftId, body); }
  catch (e) { delivery = { status: "failed", error: e instanceof Error ? e.message : String(e) }; }
  const delivered = DELIVERED_STATES.includes(delivery.status);
  if (delivered) await ports.resume(ctx.conversationId);
  return { status: "done", target, fieldCreated, aiUsed, delivery: delivery.status, deliveryError: delivery.error ?? null, delivered, resumed: delivered, guidanceCardId };
}
