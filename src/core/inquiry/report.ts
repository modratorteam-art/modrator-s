// Ten-section diagnostic report (pure, tested in report.test.ts).
// The AI fills a fixed structure; this module — not the prompt — decides whether each section is valid,
// fills record facts from the focused conversation itself, and marks the report incomplete when a section fails.
import { isStaleCancellation, type TimelineEvent } from "./timeline";
import { cardsStory, fixStory, handoverStory, pipelineStory, quoteBlock, understandingStory } from "./story";

export function isDiagnosisObjection(question: string): boolean {
  const q = question.replace(/[\u064B-\u065F\u0670]/g, "").replace(/[أإآ]/g, "ا");
  return /مش (?:هو )?ده اللي حصل|انت غلطان|(?:تحليلك|تشخيصك|التشخيص|التحليل|كلامك) غلط|مش (?:صحيح|صح)|that(?:'s| is) not what happened|you(?:'re| are) wrong/i.test(q);
}

export function requestsTestConversation(question: string): boolean {
  if (/(?:مش|ليست|ليس|لا تفحص|لا تفحصوا|بدون|غير)\s+(?:محادث[ةه]|شات|عميل)\s+تجريبي[ةه]?/i.test(question)) return false;
  return /(?:محادث[ةه]|شات|عميل|اختبار)\s+(?:تجريبي[ةه]?|تست)|test conversation/i.test(question);
}

export const REPORT_SECTIONS = [
  { key: "customer", title: "اسم العميل وقناته" },
  { key: "last_question", title: "سؤال العميل الأخير" },
  { key: "summary", title: "ملخص محادثة العميل" },
  { key: "understanding", title: "كيف فهم الذكاء الاصطناعي العميل" },
  { key: "pipeline", title: "مسار تعامل النظام مع الرسائل" },
  { key: "ai_response", title: "نص رد ومسودة الذكاء الاصطناعي" },
  { key: "product", title: "بيانات المنتج المستخدمة في الرد" },
  { key: "cards", title: "بطاقات التوجيه ونصوصها الحاكمة" },
  { key: "handover", title: "سبب التحويل للتدخل البشري وإيقاف الرد الآلي" },
  { key: "fix", title: "الحل وخطوات التعديل لتجنب المشكلة" },
] as const;
export type SectionKey = (typeof REPORT_SECTIONS)[number]["key"];

/** Explicit state of each section's information. */
export const SECTION_STATUSES = ["available", "not_recorded", "not_retrieved", "not_applicable", "insufficient_evidence"] as const;
export type SectionStatus = (typeof SECTION_STATUSES)[number];
export const SECTION_STATUS_LABEL: Record<SectionStatus, string> = {
  available: "معلومة متاحة", not_recorded: "غير مسجلة في السجلات", not_retrieved: "تعذر استرجاعها",
  not_applicable: "غير منطبقة على الحالة", insufficient_evidence: "تعذر تحديدها لنقص الأدلة",
};
/** Where the content comes from: system record, AI inference, unprovable, or a proposed fix. */
export const ORIGINS = ["record", "inference", "unproven", "suggestion"] as const;
export type Origin = (typeof ORIGINS)[number];
export const ORIGIN_LABEL: Record<Origin, string> = { record: "مؤكد من السجلات", inference: "استنتاج", unproven: "غير مثبت", suggestion: "اقتراح حل" };

export type ReportSection = {
  key: SectionKey; title: string; status: SectionStatus; origin: Origin;
  content: string | null; evidence: string[]; reason: string | null;
  /** Verbatim record text (customer message, draft) shown unshortened. */
  record: string | null;
  valid: boolean; problem: string | null;
};
export type DiagnosticReport = { conversation_id: string | null; sections: ReportSection[]; complete: boolean; incomplete: SectionKey[]; retried: boolean };

const s = (v: unknown, max = 6000): string | null => (typeof v === "string" && v.trim() && !/^(null|none|undefined|-|n\/a)$/i.test(v.trim()) ? v.trim().slice(0, max) : null);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => s(x, 600)).filter((x): x is string => !!x).slice(0, 15) : []);
const oneOf = <T extends string>(v: unknown, l: readonly T[]): T | null => (typeof v === "string" && (l as readonly string[]).includes(v) ? (v as T) : null);

/** Vague "no info" answers that do not say WHAT is missing or WHY. */
const VAGUE = /^(?:[\s.،]*)(لا\s+توجد\s+معلومات(?:\s+كافية)?|لا\s+يوجد|مفيش\s+معلومات|غير\s+معروف|غير\s+متاح|النظام\s+لم\s+يتمكن\s+من\s+تحديد\s+السبب|لم\s+يتم\s+التحديد|unknown|n\/a|no\s+info(?:rmation)?)[\s.،!]*$/i;
export function isVague(t: string | null): boolean {
  if (!t) return true;
  const x = t.trim();
  return x.length < 12 || VAGUE.test(x);
}
/** Generic fixes that change nothing in the system. */
const GENERIC_FIX = /^(?:[\s.،]*)(حسّ?ن\s+التعليمات|أضف\s+معلومات|درّ?ب\s+الذكاء\s+الاصطناعي|تحسين\s+(?:الردود|التعليمات)|راجع\s+البطاقات)[\s.،!]*$/;

function validate(key: SectionKey, status: SectionStatus, content: string | null, reason: string | null): string | null {
  if (status === "available") {
    if (isVague(content)) return "المحتوى فارغ أو عام بدون تفاصيل";
    if (key === "fix" && GENERIC_FIX.test(content ?? "")) return "الحل نصيحة عامة ولا يحدد مكان التعديل";
    return null;
  }
  if (isVague(reason)) return "لم يوضح ما الذي تعذر الوصول إليه ولماذا";
  return null;
}

/** Facts read straight from the focused conversation records (never from the AI). */
export type RecordFacts = {
  conversation_id: string | null; customer_name: string | null; channel: string | null;
  last_inbound: string | null; last_inbound_at: string | null;
  latest_draft: { body: string | null; status: string | null; hold_reason: string | null; created_at: string | null; sent_at: string | null } | null;
  stop: { status: string | null; paused: boolean; pause_reason: string | null } | null;
  timeline?: TimelineEvent[];
  cancellations?: string[];
  handoff_cards?: { id: string; title: string; quote: string }[];
  handoff_reason?: string | null;
  intent?: { message_intent?: string | null; needs?: string[] } | null;
};

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Extract record facts for one conversation id from the assistant context (focused.conversation_<id>). */
export function recordFactsFrom(focused: unknown, conversationId: string | null): RecordFacts {
  const empty: RecordFacts = { conversation_id: conversationId, customer_name: null, channel: null, last_inbound: null, last_inbound_at: null, latest_draft: null, stop: null };
  if (!conversationId) return empty;
  const sec = obj(obj(focused)[`conversation_${conversationId}`]);
  if (!sec["available"]) return empty;
  const rows = obj(sec["rows"]);
  const conv = obj(rows["conversation"]);
  // Only this conversation's records — never another customer's.
  if (s(conv["id"]) && conv["id"] !== conversationId) return empty;
  const cust = obj(conv["customers"]);
  const msgs = Array.isArray(rows["messages_newest_first"]) ? (rows["messages_newest_first"] as unknown[]).map(obj) : [];
  const inbound = msgs.find((m) => m["direction"] === "inbound" && s(m["body"]));
  const replies = Array.isArray(rows["replies_with_stages"]) ? (rows["replies_with_stages"] as unknown[]).map(obj) : [];
  const drafts = Array.isArray(rows["drafts"]) ? (rows["drafts"] as unknown[]).map(obj) : [];
  const d = drafts[0] ?? replies[0];
  const stop = obj(rows["stop_state"]);
  const intentRow = Array.isArray(rows["intent"]) ? obj((rows["intent"] as unknown[])[0]) : {};
  const intent = Object.keys(intentRow).length ? {
    message_intent: s(intentRow["message_intent"], 80),
    needs: list(intentRow["needs"]),
  } : null;
  const timeline = Array.isArray(rows["timeline_oldest_first"]) ? rows["timeline_oldest_first"] as TimelineEvent[] : [];
  const cancellations = drafts.filter((draft) => isStaleCancellation(s(draft["status"]), s(draft["hold_reason"])))
    .map((draft) => `${s(draft["created_at"], 60) ?? "الوقت غير مسجل"}: الرد اتلغى قبل الإرسال عشان وصلت رسالة أحدث من العميل — السبب المسجل: «${s(draft["hold_reason"], 600) ?? "superseded"}»`);
  for (const event of timeline) {
    const error = s(event["error"]);
    if (event.kind === "engine_event" && /stale.*cancel|superseded_by_newer_message/i.test(error ?? "")) cancellations.push(`${event.at}: الرد اتلغى لرسالة أحدث من العميل — السبب المسجل بالحرف: «${error}»`);
  }
  const handoffDecisions = timeline.filter((event) => event.kind === "guidance_decision" && ["handoff", "handover", "human"].includes(s(obj(event["decision"])["action"]) ?? ""));
  const lastHandoff = handoffDecisions.at(-1);
  const handoffReason = lastHandoff ? s(obj(lastHandoff["decision"])["reason"]) : s(drafts.find((draft) => draft["mode"] === "human")?.["hold_reason"]);
  const handoffCards = handoffDecisions
    .flatMap((event) => Array.isArray(event["cards"]) ? event["cards"].map((card) => ({ card: obj(card), reason: s(obj(event["decision"])["reason"]) ?? "" })) : [])
    .flatMap(({ card, reason }) => {
      const text = typeof card["text"] === "string" ? card["text"] : "";
      const quote = text.split(/(?<=[.!؟])\s+|\n| — /).find((line) => /(?:يجب|ينبغي|قم|حو[ّ]?ل|انه[ِ]?|إنهاء|انهاء).*(?:إنهاء|انهاء|التدخل البشري|لبشري|لموظف|للموظف|المحادثة)/.test(line));
      const id = s(card["id"], 80);
      const title = s(card["title"], 200);
      // Being among the retrieved cards alone is not evidence that this instruction caused the handoff.
      const linked = quote && (reason.includes(quote) || (title && reason.includes(title)));
      return id && quote && linked ? [{ id, title: title ?? "بطاقة بدون عنوان", quote }] : [];
    });
  return {
    conversation_id: conversationId,
    customer_name: s(cust["name"], 200),
    channel: s(conv["channel"], 60),
    last_inbound: inbound ? s(inbound["body"], 6000) : null,
    last_inbound_at: inbound ? s(inbound["created_at"], 60) : null,
    latest_draft: d ? { body: s(d["body"], 6000), status: s(d["status"], 60), hold_reason: s(d["hold_reason"], 600), created_at: s(d["created_at"], 60), sent_at: s(d["sent_at"], 60) } : null,
    stop: Object.keys(stop).length ? { status: s(stop["status"], 60), paused: stop["auto_reply_paused"] === true, pause_reason: s(stop["pause_reason"], 600) } : null,
    timeline, cancellations, handoff_cards: handoffCards, handoff_reason: handoffReason, intent,
  };
}

/** Overlay record facts on the AI's sections: records are authoritative for identity, the customer's words and the draft text. */
function applyFacts(key: SectionKey, sec: Omit<ReportSection, "valid" | "problem">, f: RecordFacts): Omit<ReportSection, "valid" | "problem"> {
  if (key === "customer") {
    if (!f.conversation_id) return sec;
    const name = f.customer_name ?? "الاسم غير مسجل في بيانات العميل";
    const line = `${name} — القناة: ${f.channel ?? "غير مسجلة"} — معرف المحادثة: ${f.conversation_id}`;
    return { ...sec, status: "available", origin: "record", record: line, content: line };
  }
  if (key === "last_question") {
    if (f.last_inbound) return { ...sec, status: "available", origin: "record", record: f.last_inbound, content: `آخر رسالة نصية من العميل${f.last_inbound_at ? ` (${f.last_inbound_at})` : ""}.` };
    if (f.conversation_id && sec.status === "available") return { ...sec, status: "not_recorded", content: null, reason: "لا توجد رسالة نصية واردة من العميل في سجل هذه المحادثة", record: null };
    return sec;
  }
  if (key === "ai_response" && f.latest_draft?.body) {
    const st = [f.latest_draft.status && `الحالة: ${f.latest_draft.status}`, f.latest_draft.hold_reason && `سبب التعليق: ${f.latest_draft.hold_reason}`, f.latest_draft.sent_at && `أُرسل: ${f.latest_draft.sent_at}`].filter(Boolean).join(" — ");
    return { ...sec, status: "available", origin: "record", record: f.latest_draft.body, content: [st || "آخر مسودة مسجلة للمحادثة.", ...(f.cancellations ?? [])].join("\n") };
  }
  if (key === "pipeline" && f.timeline?.length) {
    return { ...sec, status: "available", origin: "record", content: f.timeline.map(timelineLine).join("\n"), reason: null };
  }
  if (key === "handover" && f.stop) {
    const line = f.stop.paused || f.stop.status === "needs_human"
      ? `المحادثة حالتها «${f.stop.status ?? "غير مسجلة"}» والرد الآلي متوقف${f.stop.pause_reason || f.handoff_reason ? ` — السبب المسجل: «${f.stop.pause_reason ?? f.handoff_reason}»` : " — بدون سبب مسجل"}.`
      : `لم يحدث تحويل للتدخل البشري: حالة المحادثة «${f.stop.status ?? "غير مسجلة"}» والرد الآلي شغال.`;
    const cards = (f.handoff_cards ?? []).map((card) => `في قرار التحويل شاركت بطاقة «${card.title}» ونص الإيقاف فيها بالحرف: «${card.quote}». النص الحالي للبطاقة قد يكون اتغير بعد القرار؛ الربط ده من سجل قرار التحويل مش من وجود البطاقة وحده.`);
    return { ...sec, status: "available", origin: "record", content: [line, ...cards].join("\n"), reason: null };
  }
  if (key === "fix" && f.handoff_cards?.length && (f.stop?.paused || f.stop?.status === "needs_human")) {
    const content = f.handoff_cards.map((card) => `في «مصادر التوجيه» ← «بطاقات التوجيه» افتح «${card.title}». راجع جملة «${card.quote}» واستبدل أمر الإيقاف فقط بالنص المقترح: «استمر في الرد على العميل بالمعلومات المؤكدة من بيانات المنتج وبطاقات التوجيه والسياسات المتاحة، واسأله عن البيانات اللازمة لإكمال طلبه. لو معلومة أساسية مش متاحة، اسأل سؤال توضيحي محدد؛ متنهِش المحادثة أو تحولها لموظف لمجرد انطباق الحالة دي.» حافظ على باقي تعليمات البطاقة. بعد التعديل: البوت يقدر يكمل بدل الإيقاف في الحالة دي. اختبر نفس رسائل العميل في محادثة تجريبية قبل اعتماد التعديل.`).join("\n");
    return { ...sec, status: "available", origin: "suggestion", content, reason: null };
  }
  return sec;
}

/** Normalize anything (AI output or stored JSON) into exactly ten sections in fixed order, then validate each. */
export function normalizeReport(raw: unknown, facts?: RecordFacts, opts: { retried?: boolean } = {}): DiagnosticReport {
  const r = obj(raw);
  const src = Array.isArray(r["sections"])
    ? Object.fromEntries(r["sections"].map(obj).filter((section) => typeof section["key"] === "string").map((section) => [String(section["key"]), section]))
    : obj(r["sections"] ?? r);
  const sections = REPORT_SECTIONS.map(({ key, title }) => {
    const x = obj(src[key]);
    let status = oneOf(x["status"], SECTION_STATUSES) ?? (s(x["content"]) ? "available" : "not_retrieved");
    const content = s(x["content"]);
    if (status === "available" && !content) status = "not_retrieved";
    let origin = oneOf(x["origin"], ORIGINS) ?? (key === "fix" ? "suggestion" : "inference");
    if (status !== "available") origin = "unproven";
    let sec: Omit<ReportSection, "valid" | "problem"> = { key, title, status, origin, content: status === "available" ? content : null, evidence: list(x["evidence"]), reason: s(x["reason"], 1500), record: s(x["record"]) };
    if (facts) sec = applyFacts(key, sec, facts);
    const problem = validate(key, sec.status, sec.content, sec.reason);
    return { ...sec, valid: !problem, problem };
  });
  // A stored report keeps the sections it was finalized as incomplete (their placeholder reason never counts as content).
  const stored = new Set(Array.isArray(r["incomplete"]) ? (r["incomplete"] as unknown[]).filter((k): k is string => typeof k === "string") : []);
  for (const x of sections) if (stored.has(x.key) && x.valid) { x.valid = false; x.problem = "القسم لم يكتمل وقت إنشاء التقرير"; }
  const incomplete = sections.filter((x) => !x.valid).map((x) => x.key);
  return { conversation_id: facts?.conversation_id ?? s(r["conversation_id"], 80), sections, complete: incomplete.length === 0, incomplete, retried: opts.retried ?? r["retried"] === true };
}

/** Merge a retry answer into only the sections that were invalid; valid sections are never overwritten. */
export function mergeRetry(first: DiagnosticReport, retryRaw: unknown, facts?: RecordFacts): DiagnosticReport {
  const retry = normalizeReport(retryRaw, facts);
  const sections = first.sections.map((sec) => {
    if (sec.valid) return sec;
    const r = retry.sections.find((x) => x.key === sec.key);
    return r && r.valid ? r : sec;
  });
  return finalizeReport({ ...first, sections, retried: true });
}

/** After the last attempt: an invalid section stays visible with an explicit "could not complete" state — never dropped, never invented. */
export function finalizeReport(rep: DiagnosticReport): DiagnosticReport {
  const sections = rep.sections.map((sec) => sec.valid ? sec : {
    ...sec, status: "not_retrieved" as const, origin: "unproven" as const, content: null,
    reason: sec.reason && !isVague(sec.reason) ? sec.reason : `القسم ناقص: ${sec.problem ?? "لم يصل محتوى صالح"}${rep.retried ? " حتى بعد إعادة المحاولة" : ""}.`,
  });
  const incomplete = rep.sections.filter((x) => !x.valid).map((x) => x.key);
  return { ...rep, sections, incomplete, complete: incomplete.length === 0 };
}

/** Prompt block describing the fixed report structure. */
export const REPORT_PROMPT = `تقرير التشخيص (بيانات داخلية مخفية، مش جوه markdown_text اللي يفضل كلام شات قصير): لما السؤال عن محادثة عميل معيّنة ضيف داخل diagnosis حقل "report" بالشكل ده بالظبط، فيه العشر أقسام كلها بالترتيب حتى لو المعلومة مش موجودة:
"report":{"sections":{${REPORT_SECTIONS.map((x) => `"${x.key}":{...}`).join(",")}}}
كل قسم: {"status":"available|not_recorded|not_retrieved|not_applicable|insufficient_evidence","origin":"record|inference|unproven|suggestion","content":"المحتوى الفعلي أو null","evidence":["الدليل: اسم السجل/معرف البطاقة/نص المسودة"],"reason":"لو status مش available: إيه بالظبط اللي ناقص وليه","record":"النص الأصلي حرفيًا لو موجود (رسالة العميل/المسودة/نص البطاقة) أو null"}
معاني الأقسام: ${REPORT_SECTIONS.map((x) => `${x.key}=${x.title}`).join("، ")}.
- content في كل قسم من العشرة: فقرة كاملة مفصلة بالعامية المصرية زي ما واحد بيحكي لصاحبه اللي حصل، مش فصحى ولا لغة تقارير، 3 جمل على الأقل، تشرح إيه اللي حصل بالظبط وإمتى وليه وإيه الدليل، من غير اختصار ولا «راجع القسم الفلاني». كل قسم لازم يفيد صاحب المتجر بمعلومة جديدة مش متكررة.
- ممنوع في content وreason أي رموز أو أقواس أو علامات تنصيص أو نجوم أو شرط أو أكواد أو معرفات أو كلمات إنجليزي تقنية؛ ممنوع أي تاريخ أو ساعة أو دقايق أو مدة زمنية بالأرقام، قول الترتيب بكلام زي «بعدها» و«قبل ما الرد يتبعت»، وممنوع المصطلحات التقنية زي مسودة معلقة أو حالة أو سجل، واكتب اسم البطاقة أو المنتج كلام عادي.
- handover وfix أطول وأعمق قسمين: handover يشرح بالتفصيل كل سبب خلى الرد يتعلق أو يطلع غلط وإزاي كل سبب أدى للتاني. fix خطوات عملية مرقمة بالكلام مش بالرموز، تركز على تعديل نص بطاقة معينة أو بيانات المنتج أو الخدمة أو إنشاء بطاقة جديدة، وتكتب النص المقترح كامل.
- origin=record للي حصل فعلًا في السجلات، inference لاستنتاجك، unproven للي مقدرتش تثبته، suggestion للحل.
- ممنوع «لا توجد معلومات كافية» لوحدها: قول إيه المعلومة وليه مش موجودة.
- cards: اذكر كل بطاقة شاركت فعلًا باسمها ونصها الحاكم بين «»، وفرّق بينها وبين البطاقات الموجودة اللي ما اتستدعتش.
- product: الاسم والسعر (قطاعي/جملة) والتوفر ومصدرها، ووضّح المتعارض أو الناقص.
- pipeline: كل مرحلة بوقتها: الاستلام، تجهيز الرد، أي إلغاء أو تعديل وسببه وتوقيته، ولحظة التوقف.
- ai_response وpipeline: status وhold_reason لكل مسودة هما الدليل، مش نص الشات وحده. الإلغاء لرسالة أحدث (newer inbound / stale cancellation) يتذكر صراحة في التقرير، وفي markdown_text كجملة حوارية في أول سطر حتى لو فيه مسودة أحدث منه.
- handover وcards: لو قرار التوجيه وسبب التوقف يثبتوا إن جملة بطاقة أمرت بالتحويل، اقتبس الجملة كاملة بالحرف (مثل «يجب إنهاء المحادثة للتدخل البشري»). fix يقدم بدلها نص يتيح استمرار الرد، مش تعديل سعر غير مرتبط.
- عند اعتراض التاجر: اعتذار فوري، إعادة قراءة timeline_oldest_first والمسودات والأحداث الخام، عرض تسلسل حرفي بالتوقيت ثم تأكيد اسم العميل؛ ممنوع تكرار تحليل سابق أو إصلاح مبني عليه.
- fix: السبب الجذري + مكان التعديل بالظبط (البطاقات/المنتجات/الإعدادات) + نص جاهز للنسخ + السلوك المتوقع بعده + طريقة اختباره بمحادثة تجريبية.
- ممنوع تاخد أي معلومة من محادثة عميل تاني.`;

/** Prompt for retrying only the invalid sections. */
export function retryPrompt(rep: DiagnosticReport): string {
  const bad = rep.sections.filter((x) => !x.valid).map((x) => `${x.key} (${x.title}): ${x.problem}`).join("\n");
  return `الأقسام دي في تقرير التشخيص ناقصة أو مش صالحة:\n${bad}\nرجّع JSON بس: {"sections":{...}} فيه الأقسام دي بس بنفس الشكل، من نفس بيانات المحادثة المرفقة. لو المعلومة مش موجودة فعلًا حط status المناسب وreason محدد. ممنوع تختلق.`;
}

/** Literal chronological record review; no previous diagnosis or proposed changes survive an objection. */
export function timelineLine(event: TimelineEvent): string {
  const decision = obj(event["decision"]);
  const cards = Array.isArray(event["cards"]) ? event["cards"].map(obj).map((card) => `بطاقة «${card["title"] ?? "بدون عنوان"}»: «${card["text"] ?? "النص مش متسجل"}»`).join("؛ ") : "";
  const detail = event.kind === "customer_message" ? `العميل قال: «${event["text"] ?? ""}»`
    : event.kind === "sent_message" ? `رسالة مسجلة: «${event["text"] ?? ""}»`
      : event.kind === "reply_draft" ? `الرد المجهز: «${event["text"] ?? ""}» — ${event["fate"] ?? event["status"] ?? "الحالة مش متسجلة"}${event["hold_reason"] ? ` — السبب بالحرف: «${event["hold_reason"]}»` : ""}`
        : event.kind === "guidance_decision" ? `قرار التوجيه المسجل: «${decision["action"] ?? "مش متسجل"}» — السبب: «${decision["reason"] ?? "مش متسجل"}»${cards ? ` — ${cards}` : ""}`
          : `حدث مسجل: «${event["event"] ?? ""}» — الحالة: «${event["status"] ?? "مش متسجلة"}»${event["error"] ? ` — السبب بالحرف: «${event["error"]}»` : ""}`;
  return `${event.at}${event.seconds_after_previous == null ? "" : ` (بعد ${event.seconds_after_previous} ثانية)`} — ${detail}`;
}

export function objectionReview(facts: RecordFacts): string {
  const story = facts.timeline?.length ? pipelineStory(facts.timeline, humanize) : "";
  const who = facts.customer_name ? humanize(facts.customer_name) : null;
  return [
    "آسف يا فندم، عندك حق تراجعني. رجعت قريت اللي حصل في المحادثة من الأول، ومش هكرر كلامي اللي فات.",
    `### اللي حصل بالترتيب\n\n${story || "مش لاقي خطوات المحادثة دي متسجلة عندي، فمش هقدر أحكيلك اللي حصل من غير ما أخمن، ومش هخمن."}`,
    facts.stop?.paused || facts.stop?.status === "needs_human" ? "ولحد دلوقتي الرد الآلي واقف للمحادثة دي ومستني حد من فريقك." : "",
    who ? `حضرتك تقصد محادثة العميل ${who}، صح؟` : "قولي اسم العميل اللي تقصده عشان أتأكد إني بتكلم عن الشخص الصح.",
  ].filter(Boolean).join("\n\n");
}

/** Sections always collected but shown to the owner only when the question asks for them. */
const ON_REQUEST: Record<string, RegExp> = {
  customer: /اسم|مين العميل|قنا[ةه]|معرف|رقم/,
  last_question: /آخر سؤال|اخر سؤال|آخر رسال|اخر رسال|سأل عن ايه|سال عن ايه|قال ايه/,
  summary: /ملخص|لخص|اختصر المحادث/,
  ai_response: /مسود|نص الرد|رد الذكاء|كتب ايه|رد بايه|رد ب ايه/,
};
/** Order of the sections the owner sees. */
export const SHOWN_ORDER = ["understanding", "product", "cards", "pipeline", "handover", "fix"] as const;
export const SHOWN_TITLES: Record<string, string> = {
  customer: "العميل", last_question: "آخر سؤال للعميل", summary: "ملخص المحادثة", ai_response: "الرد اللي جهزه المساعد",
  understanding: "إزاي فهم المساعد العميل", product: "بيانات المنتج اللي اتبنى عليها الرد", cards: "بطاقات التوجيه وكلامها اللي حكم الرد",
  pipeline: "إزاي اتعامل النظام مع الرسالة", handover: "ليه الرد اتعلق أو طلع بالشكل ده", fix: "الحل وخطوات التعديل",
};

/** Clean human text: no dates, times, brackets, quotes, symbols, emoji, ids or codes. */
export function humanize(text: string): string {
  return text
    .replace(/\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g, "")
    .replace(/(?:يوم\s*)?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?/g, "")
    .replace(/(?:في\s+|على\s+)?(?:الساعة|الساعه)\s*\d{1,2}(?::\d{2})?(?:\s*(?:ص|م|صباحًا|مساءً|صباحا|مساء))?/g, "")
    .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, "")
    .replace(/(?:بعد|خلال|في)\s+\d+\s*(?:ثانية|ثواني|ثوانٍ|ثوان|دقيقة|دقايق|دقائق|ساعة|ساعات)/g, "")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "")
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, "")
    .replace(/\p{Extended_Pictographic}|\uFE0F/gu, "")
    .replace(/[«»"“”'`*#_|<>{}\[\]()~^=+\\@$%&•▪►✓✔✗→←]/g, "")
    .replace(/^\s*[-–—]\s*/gm, "")
    .replace(/\s*[—–]\s*/g, "، ")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([،.:؟])/g, "$1")
    .replace(/([،.:])\s*\1+/g, "$1")
    .replace(/،\s*\./g, ".")
    .trim();
}

const CHANNEL_WORDS: Record<string, string> = { messenger: "ماسنجر", whatsapp: "واتساب", instagram: "إنستجرام", web: "الموقع" };
const UNCLEAR = "المعلومة دي مش واضحة في اللي اتسجل عن المحادثة دي، فمش هقدر أأكدها لك.";

/** Human paragraphs for one section: built from the records when possible, else the AI's text cleaned. */
function sectionText(key: string, sec: ReportSection | undefined, f: RecordFacts | undefined): string {
  const ai = sec && sec.valid && sec.status === "available" && sec.content ? humanize(sec.content) : "";
  const t = f?.timeline ?? [];
  if (f) {
    if (key === "customer") return `العميل اسمه ${humanize(f.customer_name ?? "مش متسجل")}، وكلمنا من ${CHANNEL_WORDS[f.channel ?? ""] ?? "قناة مش متسجلة"}.`;
    if (key === "last_question" && f.last_inbound) return `آخر حاجة العميل قالها:\n\n${quoteBlock(f.last_inbound, humanize)}`;
    if (key === "ai_response" && f.latest_draft?.body) return `آخر رد المساعد كتبه كان كده:\n\n${quoteBlock(f.latest_draft.body, humanize)}`;
    if (key === "pipeline" && t.length) return pipelineStory(t, humanize) || UNCLEAR;
    if (key === "cards") { const c = cardsStory(t, humanize); if (c) return ai ? `${c}\n\n${ai}` : c; }
    if (key === "handover") { const h = handoverStory(f, humanize); if (h) return h; }
    if (key === "fix") { const x = fixStory(f, humanize); if (x) return x; }
    if (key === "understanding" && !ai) { const u = understandingStory(f, humanize); if (u) return u; }
    if (key === "product" && !ai) {
      const draft = t.filter((e) => e.kind === "reply_draft" && typeof e["text"] === "string" && /\d/.test(e["text"] as string)).at(-1);
      if (draft) return `ملقتش بيانات المنتج نفسها في اللي قريته عن المحادثة دي، بس الرد اللي المساعد كتبه كان مبني على المعلومات دي:\n\n${quoteBlock(String(draft["text"]), humanize)}\n\nلو السعر أو الحد الأدنى ده مش مظبوط، عدّله في صفحة المنتج نفسه.`;
    }
  }
  return ai || UNCLEAR;
}

/** A free follow-up answer about a customer conversation: each paragraph cleaned, paragraphs kept apart. */
export function cleanFollowup(text: string): string {
  return text.split(/\n{2,}/).map((p) => p.split("\n").map(humanize).filter(Boolean).join("\n\n")).filter(Boolean).join("\n\n");
}

/** The owner-facing message: a titled, visually separated story in the fixed order; private sections only on request. */
export function reportAsMessage(report: DiagnosticReport, question = "", facts?: RecordFacts): string {
  const extra = Object.keys(ON_REQUEST).filter((k) => ON_REQUEST[k]!.test(question));
  const keys = [...extra, ...SHOWN_ORDER];
  return keys.map((key) => `### ${SHOWN_TITLES[key]}\n\n${sectionText(key, report.sections.find((x) => x.key === key), facts)}`).join("\n\n");
}
