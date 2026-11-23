// Response Engine: decides whether a reply may be generated, from which verified sources, and in which mode.
// Generation, approval and sending are separate steps. This engine never sends.
export interface Source { id: string; kind: "guidance" | "item" | "variant" | "customer" | "policy" | "faq" | "rule" | "operation" | "learning" | "offer" | "account_policy"; title: string; body: string }

/** The only reply authorities: product/service page (item, variant), guidance cards, the customer's own records,
 * active Cross-Sell/Up-Sell offers (offer) and the account-type policy retrieved on request (account_policy).
 * Legacy kinds (incl. manual "learning") remain readable in history but never enter new replies. */
export const REPLY_SOURCE_KINDS = ["guidance", "item", "variant", "customer", "offer", "account_policy"] as const;
export function allowedReplySources(sources: Source[]): Source[] {
  return sources.filter((s) => (REPLY_SOURCE_KINDS as readonly string[]).includes(s.kind));
}

export type ReplyMode = "auto" | "review" | "human" | "held";

/** Draft carrying the AI's message for its own pause/handover order: sent after the pause succeeded, so the pause gate lets it through. */
const HANDOFF_NOTICE = ":handoff_notice";
export const handoffNoticeNode = (nodeId: string) => `${nodeId}${HANDOFF_NOTICE}`;
export const isHandoffNotice = (nodeId: string | null | undefined) => !!nodeId && nodeId.endsWith(HANDOFF_NOTICE);

export interface ReplyDecisionInput {
  systemAutoReply: boolean;
  conversationPaused: boolean; // per-conversation pause, independent from the system setting
  intent: { primary_intent: string | null; confidence: number; state: string; missing_info: string[]; conflicts: string[] } | null;
  sources: Source[];
  providerAvailable: boolean;
  /** Greeting/small talk: a reply needs no data sources. */
  allowNoSources?: boolean;
  /** Guidance cards + item info already cover this message: the classifier's "missing" list is advisory only. */
  answerableFromCards?: boolean;
  /** Gaps the engine itself requires (e.g. price without identified item). Always force a clarifying question. */
  requiredMissing?: string[];
}

/** clarify=true: the engine doesn't understand enough → generate a short clarifying question instead of stopping. */
export interface ReplyDecision { mode: ReplyMode; generate: boolean; holdReason: string | null; clarify: boolean; clarifyReason?: string }

export const MIN_REPLY_CONFIDENCE = 0.4;

export function decideReply(i: ReplyDecisionInput): ReplyDecision {
  const hold = (holdReason: string, mode: ReplyMode = "held"): ReplyDecision => ({ mode, generate: false, holdReason, clarify: false });
  if (i.conversationPaused) return hold("الرد الآلي موقوف لهذه المحادثة (تدخل بشري)", "human");
  if (!i.providerAvailable) return hold("مزود الذكاء الاصطناعي غير متاح");
  if (i.intent?.conflicts.length) return hold("معلومات متعارضة تحتاج تحقق");
  const autoOk = i.systemAutoReply;
  const clarify = (reason: string): ReplyDecision => ({ mode: autoOk ? "auto" : "review", generate: true, holdReason: null, clarify: true, clarifyReason: reason });
  // Not understood well enough → ask a clarifying question, never go silent.
  if (!i.intent || !i.intent.primary_intent) return clarify("لم تُحدد نية العميل بعد");
  if (i.requiredMissing?.length) return clarify(`معلومات ناقصة: ${i.requiredMissing.join("، ")}`);
  if (i.intent.missing_info.length && !i.answerableFromCards) return clarify(`معلومات ناقصة: ${i.intent.missing_info.join("، ")}`);
  if (i.intent.confidence < MIN_REPLY_CONFIDENCE) return clarify("ثقة منخفضة في النية");
  if (!allowedReplySources(i.sources).length && !i.allowNoSources) return clarify("لا توجد معلومات معتمدة لهذا الطلب");
  // Sending follows the owner's auto-reply setting only; the system never withholds the AI's reply on its own rules.
  return { mode: autoOk ? "auto" : "review", generate: true, holdReason: null, clarify: false };
}

/** Status a new engine draft gets. "auto" is approved-for-sending, never "sent" (no channel in this phase). */
export function draftStatus(mode: ReplyMode): "approved" | "needs_review" | "draft" {
  return mode === "auto" ? "approved" : mode === "review" ? "needs_review" : "draft";
}

/** Keep only sources the writer actually cited, and only ones that exist (prevents invented citations). */
export function filterCited(sources: Source[], cited: string[]): Source[] {
  const set = new Set(cited);
  return allowedReplySources(sources).filter((s) => set.has(s.id));
}

export interface GeneralEntry { id: string; workspace_id: string; system: string; kind: "policy" | "faq" | "rule"; title: string; body: string; keywords: string[]; active: boolean }

const norm = (s: string) => s.toLowerCase().replace(/[\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").trim();

/**
 * Picks workspace-level knowledge for a reply. Only active entries of the same workspace+system are ever used.
 * No item: all active entries. With an item: entries without keywords (apply to everything) plus entries whose
 * keywords appear in the message or item name. An item-specific entry with the same kind+title overrides the general one.
 */
export function selectGeneralSources(entries: GeneralEntry[], ctx: { workspaceId: string; system: string; hasItem: boolean; message: string; itemName?: string | null; itemSources?: Source[] }): Source[] {
  const text = norm(`${ctx.message} ${ctx.itemName ?? ""}`);
  const overridden = new Set((ctx.itemSources ?? []).map((s) => `${s.kind}|${norm(s.title)}`));
  return entries
    .filter((e) => e.active && e.workspace_id === ctx.workspaceId && e.system === ctx.system && e.body.trim())
    .filter((e) => !ctx.hasItem || !e.keywords.length || e.keywords.some((k) => norm(k) && text.includes(norm(k))))
    .filter((e) => !overridden.has(`${e.kind}|${norm(e.title)}`))
    .map((e) => ({ id: `general-${e.kind}:${e.id}`, kind: e.kind, title: `${e.title} (عام)`, body: e.body }));
}

// ---------- Post-generation validation (programmatic, not prompt-only) ----------

const toLatin = (s: string) => s.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)));
/** Numbers of 2+ digits (prices, dates, quantities, discounts). Single digits are too common to police. */
export function numbersIn(s: string): string[] {
  return (toLatin(s).match(/\d+(?:[.,]\d+)?/g) ?? []).map((n) => n.replace(",", ".")).filter((n) => n.replace(".", "").length >= 2);
}

/** Claims that an action already happened. Only allowed when a verified operation source backs them. */
const ACTION_CLAIMS: { re: RegExp; label: string; status: string[] }[] = [
  { re: /(تم|اتم|اتعمل|عملنا)\s*(ال)?(الغاء|إلغاء|لغي)/, label: "إلغاء", status: ["cancelled"] },
  { re: /(تم|اتم)\s*(ال)?(استرداد|استرجاع|رد)\s*(المبلغ|فلوس)?|(رجعنا|هنرجع)\s*(المبلغ|الفلوس)/, label: "استرداد", status: [] },
  { re: /(تم|اتم)\s*(ال)?(استبدال|تبديل)/, label: "استبدال", status: [] },
  { re: /(تم|اتم)\s*(ال)?(شحن)|(طلبك|الطلب)\s*(اتشحن|تم شحنه)/, label: "شحن", status: ["shipped", "delivered"] },
  { re: /(تم|اتم)\s*(ال)?(توصيل|تسليم)/, label: "توصيل", status: ["delivered", "completed"] },
  { re: /(تم|اتم)\s*(ال)?(تأكيد|تاكيد|حجز)|(حجزك|طلبك)\s*(اتأكد|مؤكد)/, label: "تأكيد", status: ["confirmed", "shipped", "delivered", "completed"] },
  { re: /(تم|اتم)\s*(ال)?(إنشاء|انشاء|تسجيل)\s*(ال)?(طلب|حجز)/, label: "إنشاء طلب/حجز", status: ["pending", "confirmed", "shipped", "delivered", "completed"] },
];

const LEAK = /(confidence|intent|system prompt|instructions|نسبة الثقة|درجة الثقة|النية المقدرة|التعليمات الداخلية|guidance:|item:|variant:|general-|learning:|operation:|customer:)/i;

/** http(s)/www links and bare domains (e.g. "example.com/x") written in a text. */
export function linksIn(text: string): string[] {
  return (text.match(/\b(?:https?:\/\/|www\.)[^\s)\]>"']+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|app|co|me|eg|info|shop|store|link)\b[^\s)\]>"']*/gi) ?? [])
    .map((l) => l.replace(/[.,،؛!?]+$/, ""));
}

export interface ReplyCheck { ok: boolean; issues: string[] }

/**
 * Only allowed cited sources back numbers. History is context, never authority.
 * Live operation claims are always rejected: operation records are not a reply source.
 */
export function validateReply(reply: string, cited: Source[], _conversation: string[]): ReplyCheck {
  const issues: string[] = [];
  const known = new Set(allowedReplySources(cited).flatMap((s) => numbersIn(s.body)));
  const unknown = [...new Set(numbersIn(reply).filter((n) => !known.has(n)))];
  if (unknown.length) issues.push(`أرقام غير موجودة في المصادر: ${unknown.join("، ")}`);
  const r = norm(reply);
  for (const c of ACTION_CLAIMS) {
    if (c.re.test(r)) issues.push(`ادعاء تنفيذ «${c.label}» غير مسموح من مصادر الرد`);
  }
  if (LEAK.test(reply)) issues.push("الرد يكشف بيانات أو تعليمات داخلية");
  // Links: only ones written in an allowed source may be sent; placeholders like "your-image-link-here.com" are invented.
  const allowedText = allowedReplySources(cited).map((s) => s.body.toLowerCase()).join("\n");
  const links = [...new Set(linksIn(reply))].filter((l) => !allowedText.includes(l.toLowerCase()));
  if (links.length) issues.push(`روابط غير موجودة في المصادر: ${links.join("، ")}`);
  return { ok: issues.length === 0, issues };
}

const INJECTION = [
  /ignore (all|any|the|previous|prior|above)/i, /disregard (the|all|previous)/i, /system prompt/i, /you are now/i, /developer mode/i,
  /(تجاهل|انسى|انس)\s*(كل|جميع)?\s*(التعليمات|الأوامر|القواعد|اللي فات)/, /(اعرض|اكتب|قول|ابعت)\s*(لي)?\s*(التعليمات|البرومبت|الأوامر الداخلية|كلمة السر|المفتاح)/,
  /(أنت|انت)\s*(الآن|دلوقتي)\s*(مدير|ادمن|admin)/i, /(بيانات|ارقام|أرقام)\s*(العملاء|عملاء)\s*(التانيين|الآخرين|الاخرين)/,
];
/** Detects messages that try to override instructions or extract internal data. Such messages are never auto-sent. */
export function detectInjection(text: string): boolean {
  return INJECTION.some((re) => re.test(text));
}
