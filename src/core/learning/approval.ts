// Approve pipeline for manual learning (pure orchestration; all I/O goes through ports).
// One approval: save the answer in its official place → internal AI decides whether a form field is needed →
// create that field → send the reply to the customer → resume automatic replies.
import { FIELD_TYPES, generateFieldKey, normalizeFieldValue, type FieldType } from "@/core/registry/fields";
import { resolveConflict, type ConflictChoice, type LearnSection } from "./index";
import type { Attachment } from "@/core/media";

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
  /** Owner-approved photos/voice that accompany the reply and stay on the card as its positive media. */
  media?: Attachment[] | null | undefined;
}

export interface GuidanceCardDef { title: string; description: string; item_ids: string[]; dont_text: string; resolve_text: string | null; do_media: Attachment[] }
/** The guidance card created alongside every manual approval (same form as the guidance screen). */
export function guidanceCardFor(input: ApprovalInput, question: string): GuidanceCardDef {
  const ids = [...new Set([...(input.itemIds ?? []), ...(input.itemId ? [input.itemId] : [])])];
  return { title: (input.title.trim() || question).slice(0, 300), description: withOwnerRules(input.body, input.conditions, null), item_ids: ids, dont_text: input.dontText?.trim() ?? "", resolve_text: input.resolution?.trim() || null, do_media: input.media ?? [] };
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
  /** Internal AI: writes the human reply from the owner's instruction; null when unavailable. */
  phrase?(a: { question: string; instruction: string; conversationId: string }): Promise<string | null>;
  /** Sends the phrased text; attachments go out before it (owner-approved photos/voice only). */
  deliver(draftId: string, body: string, attachments: Attachment[]): Promise<{ status: string; error?: string | null }>;
  /** Rejects media outside this workspace/system or missing from storage. */
  checkMedia?(media: Attachment[]): Promise<void>;
  resume(conversationId: string): Promise<void>;
  /** Live chat state at approval time: the draft's question and every message after it (oldest first). */
  timeline?(): Promise<ApprovalTimeline>;
  /** Cancels the held draft (never sent); reason is kept on the draft. */
  cancelDraft?(draftId: string, reason: string): Promise<void>;
  /** Runs the engine on the customer's latest message, so the card just saved applies to the current context. */
  reprocess?(conversationId: string, latest: { id: string; body: string }, opts?: { reuseIntent: boolean }): Promise<{ status: string; error?: string | null }>;
  createGuidanceCard?(card: GuidanceCardDef): Promise<string>;
  /** Existing active guidance card of this workspace/system; null when missing. */
  loadCard?(cardId: string): Promise<CardContent | null>;
  /** Updates the same card in place (never a copy). */
  updateCard?(cardId: string, patch: CardEdits): Promise<void>;
  recordConflict?(target: Target, existing: string, proposed: string, ctx: ApprovalContext, reason?: string, source?: string | null): Promise<void>;
  /** Internal AI reviews the new card against the official index and any data it requests, and decides (by meaning,
   *  never text matching) whether it conflicts with existing knowledge; null = AI unavailable/failed. */
  judgeConflict?(a: { question: string; proposed: string; existing: string | null; target: Target }): Promise<ConflictVerdict | null>;
  /** Internal AI: picks the learning section; null when unavailable. */
  judgeSection?(a: { question: string; answer: string; itemName: string | null }): Promise<unknown | null>;
}
export interface ConflictVerdict { conflict: boolean; reason: string; existingText?: string; source?: string | null }
export type ApprovalResult =
  | { status: "conflict"; existing: string; fieldId: string | null }
  | { status: "done"; target: Target; fieldCreated: { id: string; label: string } | null; aiUsed: boolean; delivery: string; deliveryError: string | null; delivered: boolean; resumed: boolean; guidanceCardId: string | null; plan: DeliveryPlan["action"] };

export interface TimelineMessage { id: string; direction: string; body: string; created_at: string }
export interface ApprovalTimeline { questionId: string | null; questionAt: string | null; questionBody?: string | null; after: TimelineMessage[] }
export type DeliveryPlan =
  | { action: "send" }
  | { action: "skip"; reason: string }
  | { action: "reprocess"; latest: { id: string; body: string }; reason: string }
  | { action: "reevaluate"; latest: { id: string; body: string }; reason: string };
export const REPLIED_REASON = "تم الرد على العميل يدويًا بعد هذا السؤال — أُلغي الرد القديم ولم يُرسل";
export const REEVALUATE_REASON = "اعتُمدت البطاقة — أُلغي الرد القديم وأُعيد تقييم سؤال العميل بالمحرك الحالي";
export const NEWER_INBOUND_REASON = "أرسل العميل رسائل أحدث — أُلغي الرد القديم وأُعيدت المعالجة على آخر رسالة";

/** Decides what approval does with the old held draft, from the live chat state (pure).
 *  Newest customer message unanswered → reprocess it; already answered after the question → skip; nothing new → send. */
export function planDelivery(t: ApprovalTimeline | null): DeliveryPlan {
  if (!t) return { action: "send" };
  const after = t.after.filter((m) => m.direction === "inbound" || m.direction === "outbound");
  if (!after.length) {
    // Nothing new: re-run the live engine on the customer's real question (never the old draft).
    if (t.questionId && t.questionBody?.trim()) return { action: "reevaluate", latest: { id: t.questionId, body: t.questionBody }, reason: REEVALUATE_REASON };
    return { action: "send" };
  }
  const last = after[after.length - 1]!;
  if (last.direction === "inbound") return { action: "reprocess", latest: { id: last.id, body: last.body }, reason: NEWER_INBOUND_REASON };
  return { action: "skip", reason: REPLIED_REASON };
}

/** Delivery outcomes that mean the customer got (or will get) the reply. */
export const DELIVERED_STATES = ["simulated", "pending", "sending", "retry", "accepted", "sent", "delivered", "read"];

/** Tells the phrasing AI that approved media go with its text, so it never invents what they contain. */
export function withMediaNote(instruction: string, media: Attachment[]): string {
  if (!media.length) return instruction;
  const kinds = [media.some((m) => m.kind === "image") ? "صور" : "", media.some((m) => m.kind === "audio") ? "رسالة صوتية" : ""].filter(Boolean).join(" و");
  return `${instruction}\nسيُرسل مع ردك مرفقات معتمدة (${kinds}): أشر إليها بشكل طبيعي إن لزم، ولا تصف محتواها أو تخترع تفاصيل عنها.`;
}
/** Media that may be sent: positive assets not also listed as "don't" examples, deduplicated by path. */
export function sendableMedia(doMedia: Attachment[], dontMedia: Attachment[] = []): Attachment[] {
  const forbidden = new Set(dontMedia.map((a) => a.path));
  const out = new Map<string, Attachment>();
  for (const a of doMedia) if (!forbidden.has(a.path)) out.set(a.path, a);
  return [...out.values()];
}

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

type Outcome = { delivery: string; deliveryError: string | null; delivered: boolean; resumed: boolean; plan: DeliveryPlan["action"] };

/** Phrase + send the old draft only when the chat is still waiting on that question; otherwise cancel it and,
 *  when the customer wrote again, let the engine answer the latest message with the newly approved card. */
async function finish(ports: ApprovalPorts, draftId: string, ctx: ApprovalContext, instruction: string, outgoing: Attachment[]): Promise<Outcome> {
  let plan: DeliveryPlan;
  try { plan = planDelivery(ports.timeline ? await ports.timeline() : null); } catch { plan = { action: "send" }; }
  // Without an engine port (e.g. tests/legacy), re-evaluation falls back to phrasing the approved answer.
  if (plan.action === "reevaluate" && !ports.reprocess) plan = { action: "send" };
  if (plan.action !== "send") {
    await ports.cancelDraft?.(draftId, plan.reason);
    await ports.resume(ctx.conversationId);
    if (plan.action === "skip") return { delivery: "skipped", deliveryError: null, delivered: false, resumed: true, plan: plan.action };
    let r: { status: string; error?: string | null };
    try { r = ports.reprocess ? await ports.reprocess(ctx.conversationId, plan.latest, { reuseIntent: plan.action === "reevaluate" }) : { status: "failed", error: "إعادة المعالجة غير متاحة" }; }
    catch (e) { r = { status: "failed", error: e instanceof Error ? e.message : String(e) }; }
    return { delivery: r.status, deliveryError: r.error ?? null, delivered: DELIVERED_STATES.includes(r.status), resumed: true, plan: plan.action };
  }
  let reply: string | null = null;
  try { reply = ports.phrase ? await ports.phrase({ question: ctx.question, instruction: withMediaNote(instruction, outgoing), conversationId: ctx.conversationId }) : null; } catch { reply = null; }
  let delivery: { status: string; error?: string | null };
  if (!reply?.trim()) delivery = { status: "failed", error: "تعذرت صياغة الرد بالذكاء الاصطناعي — لم يُرسل شيء للعميل" };
  else try { delivery = await ports.deliver(draftId, reply.trim(), outgoing); }
  catch (e) { delivery = { status: "failed", error: e instanceof Error ? e.message : String(e) }; }
  const delivered = DELIVERED_STATES.includes(delivery.status);
  if (delivered) await ports.resume(ctx.conversationId);
  return { delivery: delivery.status, deliveryError: delivery.error ?? null, delivered, resumed: delivered, plan: "send" };
}

export async function runApproval(ports: ApprovalPorts, input: ApprovalInput): Promise<ApprovalResult> {
  const body = input.body.trim();
  if (!body) throw new Error("اكتب الرد قبل الاعتماد");
  const media = input.media ?? [];
  if (media.length) await ports.checkMedia?.(media);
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

  // 2) Conflict review: the AI decides (index + requested data); the system only executes its verdict.
  const cur = pendingField ? null : await ports.existing(target);
  if (!input.choice) {
    if (ports.judgeConflict) {
      const v = await ports.judgeConflict({ question: ctx.question, proposed: value, existing: cur, target });
      if (!v) throw new Error("تعذر فحص التعارض بالذكاء الاصطناعي — لم يُحفظ شيء، حاول مرة أخرى");
      if (v.conflict) {
        const existing = v.existingText?.trim() || cur || "";
        await ports.recordConflict?.(target, existing, value, ctx, v.reason, v.source ?? null);
        return { status: "conflict", existing, fieldId: target.kind === "field_value" ? target.fieldId : null };
      }
      // No conflict: the usual approval continues; compatible knowledge text keeps both, a form value takes the new answer.
      if (cur && cur.trim() !== value.trim() && target.kind !== "field_value") value = resolveConflict(cur, value, "merge");
    } else if (cur && cur.trim() !== value.trim()) {
      await ports.recordConflict?.(target, cur, value, ctx);
      return { status: "conflict", existing: cur, fieldId: target.kind === "field_value" ? target.fieldId : null };
    }
  } else if (cur) {
    // Owner resolving a conflict the AI raised: the existing resolution flow.
    if (!input.resolution?.trim()) throw new Error("اكتب طريقة فك التعارض");
    value = resolveConflict(cur, value, input.choice);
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

  // 5) Send (or cancel/reprocess) based on the live chat, then 6) reopen automatic replies.
  const out = await finish(ports, input.draftId, ctx, body, sendableMedia(media));
  return { status: "done", target, fieldCreated, aiUsed, guidanceCardId, ...out };
}

export interface CardContent { id: string; description: string; resolve_text: string | null; dont_text: string | null; item_ids: string[]; do_media: Attachment[]; dont_media: Attachment[] }
export interface CardEdits { description: string; dont_text: string; item_ids: string[]; do_media?: Attachment[] | undefined }

/** Only the fields the owner actually changed; null when the card stays exactly as it is. */
export function cardChanges(card: CardContent, edits: CardEdits | null | undefined): CardEdits | null {
  if (!edits) return null;
  const description = edits.description.trim(), dont_text = edits.dont_text.trim();
  const ids = [...new Set(edits.item_ids)];
  const media = edits.do_media ?? card.do_media;
  const paths = (m: Attachment[]) => m.map((a) => a.path).join("|");
  const same = description === card.description.trim() && dont_text === (card.dont_text ?? "").trim()
    && ids.length === card.item_ids.length && ids.every((x) => card.item_ids.includes(x)) && paths(media) === paths(card.do_media);
  return same ? null : { description, dont_text, item_ids: ids, do_media: media };
}

/** Reuse an existing guidance card, optionally edited: the same card is updated in place (never duplicated),
 *  then the AI phrases its instruction for this customer. */
export async function runReuse(ports: ApprovalPorts, input: { draftId: string; cardId: string; edits?: CardEdits | null | undefined }): Promise<ApprovalResult> {
  const loaded = ports.loadCard ? await ports.loadCard(input.cardId) : null;
  if (!loaded) throw new Error("البطاقة المختارة غير موجودة أو غير مفعلة");
  const patch = cardChanges(loaded, input.edits);
  if (patch && !patch.description) throw new Error("الرد إلزامي");
  if (patch) {
    if (!ports.updateCard) throw new Error("تعذر تحديث البطاقة");
    const added = (patch.do_media ?? []).filter((a) => !loaded.do_media.some((b) => b.path === a.path));
    if (added.length) await ports.checkMedia?.(added);
    await ports.updateCard(loaded.id, patch);
  }
  const card: CardContent = patch ? { ...loaded, description: patch.description, dont_text: patch.dont_text, item_ids: patch.item_ids, do_media: patch.do_media ?? loaded.do_media } : loaded;
  const instruction = [card.description, card.resolve_text ? `فك التعارض: ${card.resolve_text}` : "", card.dont_text ? `لا تفعل: ${card.dont_text}` : ""].filter(Boolean).join("\n").trim();
  if (!instruction) throw new Error("البطاقة المختارة لا تحتوي على توجيهات");
  const ctx = await ports.load(input.draftId);
  const out = await finish(ports, input.draftId, ctx, instruction, sendableMedia(card.do_media ?? [], card.dont_media));
  return { status: "done", target: { kind: "workspace_knowledge", title: "", ruleKind: "faq" }, fieldCreated: null, aiUsed: true, guidanceCardId: card.id, ...out };
}
