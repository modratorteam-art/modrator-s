// Owner-facing diagnosis written as a human story in Egyptian Arabic (pure, tested in story.test.ts).
// Built from the conversation's own records, so the owner never sees raw events, statuses or codes.
import type { TimelineEvent } from "./timeline";
import { isStaleCancellation } from "./timeline";

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/** Text cleaner injected by the caller (report.humanize) to keep this module free of circular imports. */
export type Clean = (t: string) => string;

/** The customer's / bot's own words as a separate quoted block (rendered as an indented paragraph, no visible symbols). */
export function quoteBlock(text: string, clean: Clean): string {
  const lines = text.split(/\n+/).map((l) => clean(l)).filter(Boolean);
  return lines.length ? lines.map((l) => `> ${l}`).join("\n>\n") : "";
}

const STOP_LINE = /(?:يجب|ينبغي|قم|حو[ّ]?ل|انه[ِ]?|إنهاء|انهاء).*(?:إنهاء|انهاء|التدخل البشري|لبشري|لموظف|للموظف|المحادثة)/;
/** The sentence in a card that tells the bot to stop and hand over, if any. */
export function stopSentence(text: string): string | null {
  return text.split(/(?<=[.!؟])\s+|\n| — /).map((x) => x.trim()).find((line) => STOP_LINE.test(line)) ?? null;
}

const isHandoff = (e: TimelineEvent) => e.kind === "guidance_decision" && ["handoff", "handover", "human"].includes(str(obj(e["decision"])["action"]));
const cardsOf = (e: TimelineEvent) => (Array.isArray(e["cards"]) ? e["cards"].map(obj) : []).map((c) => ({ title: str(c["title"]) || "بطاقة من غير اسم", text: str(c["text"]) }));

/** Recorded reasons rewritten as plain talk. */
export function plainReason(reason: string): string {
  const r = reason.trim();
  if (/غير مسجل أو غير مصرح/.test(r)) return "المساعد شاف إن المطلوب هنا خطوة هو مش مسموح له يعملها لوحده";
  if (/الرد الآلي موقوف|auto.?reply.*pause/i.test(r)) return "الرد الآلي كان واقف للمحادثة دي";
  if (/رسالة (?:أحدث|جديدة)|newer|stale|superseded/i.test(r)) return "العميل بعت رسالة جديدة قبل ما الرد يتبعت";
  return r;
}

/** One paragraph (or paragraph + quote) per meaningful step, oldest first; technical background events are skipped. */
export function pipelineStory(timeline: TimelineEvent[], clean: Clean): string {
  const out: string[] = [];
  let lastSent = "";
  let spoke = false;
  for (const e of timeline) {
    if (e.kind === "customer_message") {
      const q = quoteBlock(str(e["text"]), clean);
      if (q) out.push(`${spoke ? "وبعدها العميل بعت" : "العميل بدأ وبعت"}:\n\n${q}`);
      spoke = true;
    } else if (e.kind === "guidance_decision") {
      const cards = cardsOf(e).map((c) => c.title);
      const named = cards.length ? ` واعتمد على بطاقة ${cards.join(" وبطاقة ")}` : "";
      const reason = str(obj(e["decision"])["reason"]);
      if (isHandoff(e)) out.push(`هنا المساعد قرر يوقف ويسيب المحادثة لحد من فريقك${named}. ${reason ? `والسبب اللي سجله إن ${clean(plainReason(reason))}.` : "ومسجلش سبب واضح للقرار ده."}`);
      else out.push(`المساعد قرا الرسالة${named || " من غير ما يلاقي بطاقة مناسبة"}، وقرر يرد على العميل${reason ? `، وكان شايف إن ${clean(reason)}` : ""}.`);
    } else if (e.kind === "reply_draft") {
      const body = str(e["text"]);
      const status = str(e["status"]);
      const hold = str(e["hold_reason"]);
      const fate = str(e["fate"]);
      const q = body ? quoteBlock(body, clean) : "";
      if (fate === "اتبعت للعميل" || status === "sent") { lastSent = body; out.push(q ? `وكتب الرد ده واتبعت للعميل فعلًا:\n\n${q}` : "وبعت رد للعميل."); }
      else if (isStaleCancellation(status || null, hold || null)) out.push(`وكتب الرد ده:\n\n${q || "> رد من غير نص"}\n\nبس الرد ده اتلغى قبل ما يوصل للعميل، لأن العميل بعت رسالة جديدة في نفس الوقت تقريبًا، فالمساعد فضّل يستنى ويرد على كلامه كله مرة واحدة.`);
      else if (/الرد الآلي موقوف/.test(hold)) out.push("ولما جه يرد بعد كده لقى الرد الآلي واقف للمحادثة دي، فماكتبش أي حاجة.");
      else if (!body) out.push(`ومكتبش أي رد، وساب المحادثة مستنية حد من فريقك يكمل${hold ? `، لأن ${clean(plainReason(hold))}` : ""}.`);
      else out.push(`وكتب الرد ده بس ماتبعتش${hold ? `، لأن ${clean(plainReason(hold))}` : ""}:\n\n${q}`);
    } else if (e.kind === "sent_message") {
      const body = str(e["text"]);
      if (body && body !== lastSent) { const q = quoteBlock(body, clean); if (q) out.push(`واتبعت للعميل الرسالة دي:\n\n${q}`); }
      lastSent = "";
    }
  }
  return out.filter((p, i) => p !== out[i - 1]).join("\n\n");
}

export type StoryFacts = {
  timeline?: TimelineEvent[];
  stop?: { status: string | null; paused: boolean; pause_reason: string | null } | null;
  last_inbound?: string | null;
  intent?: { message_intent?: string | null; needs?: string[] } | null;
};

/** Cards that took part in a handover decision and contain an explicit stop sentence. */
export function stopCards(timeline: TimelineEvent[]): { title: string; sentence: string; reason: string }[] {
  const seen = new Set<string>();
  return timeline.filter(isHandoff).flatMap((e) => cardsOf(e).map((c) => ({ title: c.title, sentence: stopSentence(c.text) ?? "", reason: str(obj(e["decision"])["reason"]) })))
    .filter((c) => c.sentence && !seen.has(c.title) && seen.add(c.title));
}

/** Every card that was read while answering, with its full text. */
export function cardsStory(timeline: TimelineEvent[], clean: Clean): string | null {
  const seen = new Map<string, string>();
  for (const e of timeline) if (e.kind === "guidance_decision") for (const c of cardsOf(e)) if (!seen.has(c.title)) seen.set(c.title, c.text);
  if (!seen.size) return null;
  const parts = [`المساعد رجع ${seen.size === 1 ? "لبطاقة واحدة" : `لـ${seen.size} بطاقات`} وهو بيتعامل مع العميل ده.`];
  for (const [title, text] of seen) {
    const stop = stopSentence(text);
    parts.push(`بطاقة ${clean(title)} مكتوب فيها الكلام ده:\n\n${quoteBlock(text, clean) || "> البطاقة دي مفيهاش نص"}`);
    if (stop) parts.push(`وخلي بالك إن البطاقة دي فيها جملة بتقول للمساعد يوقف ويسيب المحادثة لحد من فريقك، ودي الجملة اللي بتتحكم في تصرفه أكتر من أي حاجة تانية فيها.`);
  }
  return parts.join("\n\n");
}

/** Why the reply was held or came out this way: every recorded cause and how one led to the next. */
export function handoverStory(f: StoryFacts, clean: Clean): string | null {
  const t = f.timeline ?? [];
  const parts: string[] = [];
  const cancelled = t.filter((e) => e.kind === "reply_draft" && isStaleCancellation(str(e["status"]) || null, str(e["hold_reason"]) || null));
  const stops = stopCards(t);
  for (const d of cancelled) {
    const q = quoteBlock(str(d["text"]), clean);
    parts.push(`أول حاجة حصلت إن المساعد كان كتب رد للعميل${q ? `، وكان كده:\n\n${q}\n\n` : " "}بس الرد ده ماوصلش، لأن العميل بعت رسالة تانية قبل ما الرد يتبعت. ده تصرف طبيعي ومقصود، المساعد بيستنى عشان يرد على كلام العميل كله مرة واحدة بدل ما يرد رد ناقص.`);
  }
  for (const c of stops) {
    parts.push(`السبب الأساسي إن الرد وقف هو بطاقة ${clean(c.title)}. البطاقة دي فيها الجملة دي:\n\n${quoteBlock(c.sentence, clean)}\n\nفلما العميل${f.last_inbound ? ` قال ${clean(f.last_inbound.replace(/\n+/g, " "))}` : " كمل كلامه"}، البطاقة دي انطبقت عليه، والمساعد نفّذ المكتوب فيها بالحرف ووقف بدل ما يكمل مع العميل. يعني المساعد ماغلطش، هو عمل اللي البطاقة طلبته منه بالظبط.`);
  }
  if (!stops.length) {
    const h = t.filter(isHandoff).at(-1);
    const reason = h ? str(obj(h["decision"])["reason"]) : f.stop?.pause_reason ?? "";
    if (h || f.stop?.status === "needs_human") parts.push(`المساعد قرر يوقف ويسيب المحادثة لحد من فريقك${reason ? `، لأن ${clean(plainReason(reason))}` : "، ومسجلش سبب واضح للقرار ده"}. مفيش بطاقة فيها أمر صريح بالتوقف شاركت في القرار ده، فغالبًا المساعد ماكانش لاقي معلومة كفاية يكمل بيها.`);
  }
  if (f.stop?.paused || f.stop?.status === "needs_human") parts.push("ومن ساعتها الرد الآلي واقف للمحادثة دي، يعني أي رسالة جديدة من العميل المساعد مش هيرد عليها، لحد ما حد من فريقك يرد عليه بنفسه أو يرجّع الرد الآلي تاني.");
  return parts.length ? parts.join("\n\n") : null;
}

const ORDINAL = ["الأولى", "التانية", "التالتة", "الرابعة", "الخامسة", "السادسة", "السابعة"];
const steps = (list: string[]) => list.map((s, i) => `الخطوة ${ORDINAL[i] ?? i + 1}: ${s}`).join("\n\n");

/** Practical steps focused on editing cards / product data, with the full suggested text. */
export function fixStory(f: StoryFacts, clean: Clean): string | null {
  const stops = stopCards(f.timeline ?? []);
  if (!stops.length) return null;
  const suggested = "كمّل مع العميل وقوله السعر والحد الأدنى للطلب من بيانات المنتج، واسأله عن العدد اللي محتاجه وعنوانه عشان نكمل الطلب. لو العميل طلب حاجة مش موجودة في البيانات، اسأله سؤال واضح بدل ما توقف المحادثة، ولو أصر على حاجة مش في إيدك ساعتها بس سيبها لحد من الفريق.";
  return stops.map((c) => [
    `المشكلة هنا في كلام بطاقة ${clean(c.title)}، فالحل إننا نعدّل البطاقة دي بس من غير ما نلمس باقي البطاقات.`,
    steps([
      `افتح صفحة بطاقات التوجيه وادخل على بطاقة ${clean(c.title)}.`,
      `دوّر على الجملة دي وامسحها:\n\n${quoteBlock(c.sentence, clean)}`,
      `حط مكانها الكلام ده:\n\n${quoteBlock(suggested, clean)}`,
      "سيب باقي كلام البطاقة زي ما هو، زي الحد الأدنى للطلب والصور، لأنه سليم ومحتاجينه.",
      "جرب نفس كلام العميل ده في محادثة تجريبية، واتأكد إن المساعد بقى بيكمل معاه بدل ما يوقف.",
    ]),
    "ولو انت عايز فعلًا إن حد من فريقك هو اللي يقفل طلبات الجملة، سيب الجملة زي ما هي، بس زوّد قبلها إن المساعد يقول للعميل السعر والحد الأدنى الأول، عشان العميل ميحسش إنه اتساب من غير رد.",
    f.stop?.paused || f.stop?.status === "needs_human" ? "وعلى فكرة العميل ده لسه مستني لحد دلوقتي، فرد عليه بنفسك من صفحة المحادثات، وبعدها رجّع الرد الآلي للمحادثة دي." : "",
  ].filter(Boolean).join("\n\n")).join("\n\n");
}

const INTENT_WORDS: Record<string, string> = {
  ask_price: "بيسأل عن السعر", price: "بيسأل عن السعر", purchase: "عايز يشتري", order: "عايز يطلب", ask_availability: "بيسأل لو المنتج متوفر",
  ask_shipping: "بيسأل عن الشحن", greeting: "بيسلم", complaint: "عنده شكوى", order_status: "بيسأل عن طلبه",
};
/** How the bot understood the customer, from the recorded intent reading. */
export function understandingStory(f: StoryFacts, clean: Clean): string | null {
  const i = f.intent;
  if (!i) return null;
  const what = i.message_intent ? INTENT_WORDS[i.message_intent] : null;
  const needs = (i.needs ?? []).map(clean).filter((x) => x && !/^[a-z_]+$/i.test(x));
  if (!what) return null;
  return [
    `المساعد فهم إن العميل ${what ?? "عنده طلب محدد"}${f.last_inbound ? `، وده من آخر كلام قاله` : ""}.`,
    needs.length ? `وكان شايف إن عشان يرد صح محتاج: ${needs.join("، و")}.` : "",
  ].filter(Boolean).join("\n\n");
}
