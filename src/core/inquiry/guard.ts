// Post-generation guardrail for the store-owner assistant (pure, tested in guard.test.ts).
// 1) Anti-evasion: the assistant must never hand the work back to the owner ("talk to the customer yourself").
// 2) Five-section structure: the first diagnosis of a customer conversation always has the five headed sections.

export const FIVE_SECTIONS = [
  { key: "customer", title: "العميل", match: /العميل\s*[:：]/ },
  { key: "timeline", title: "إيه اللي حصل بالترتيب", match: /(إيه|ايه)\s+اللي\s+حصل/ },
  { key: "understanding", title: "البوت فهم العميل إزاي", match: /فهم\s+العميل/ },
  { key: "sources", title: "البوت استند على إيه", match: /استند/ },
  { key: "fix", title: "تعدّل إيه في النظام", match: /تعد[ّ]?ل\s+(إيه|ايه)/ },
] as const;

/** Phrases that push the work back to the owner instead of fixing the system. */
const EVASION: RegExp[] = [
  /كل[ّ]?م(?:ه|ي)?\s+(?:ال)?عميل/,
  /تواصل\s+مع(?:اه|ه|ها|اها|\s+(?:ال)?عميل)/,
  /رد[ّ]?\s+عل(?:يه|يها|ى\s+(?:ال)?عميل)\s+(?:إنت|انت|بنفسك|يدوي|يدويًا|يدويا|بشكل\s+شخصي)/,
  /(?:ترجع|ارجع)\s+ترد\s+على\s+(?:ال)?عميل/,
  /ابعت(?:له|لها|\s+لل?عميل)\s+(?:إنت\s+)?بنفسك/,
  /ابعت(?:له|لها)\s+يدوي/,
  /(?:أساعدك|اساعدك|أكتبلك|اكتبلك)\s+(?:في\s+)?(?:كتابة\s+)?(?:ال)?رد\s+(?:لل|على\s+ال)?عميل/,
  /(?:أساعدك|اساعدك)\s+في\s+كتابة\s+الرد/,
];

export const EVASION_REPLACEMENT = "الحل مش إنك ترد بنفسك: النظام محتاج تعديل في بطاقة التوجيه أو الإعداد اللي وقّف البوت (موضح في «تعدّل إيه في النظام») عشان يكمل مع العميل ده واللي زيه من غير تدخل.";

export function hasEvasion(text: string): boolean {
  return EVASION.some((r) => r.test(text));
}

/** Remove every sentence/line that contains an evasion phrase; add one system-fix sentence instead. */
export function scrubEvasion(markdown: string): { text: string; removed: number } {
  let removed = 0;
  const lines = markdown.split("\n").map((line) => {
    if (!hasEvasion(line)) return line;
    // Keep the parts of the line that are clean; split on sentence ends.
    const parts = line.split(/(?<=[.!؟?،…])\s+/);
    const kept = parts.filter((p) => { const bad = hasEvasion(p); if (bad) removed++; return !bad; });
    return kept.join(" ").trim();
  }).filter((l, i, arr) => !(l === "" && arr[i - 1] === ""));
  let text = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  if (removed) text = `${text}\n\n${EVASION_REPLACEMENT}`.trim();
  return { text, removed };
}

export function missingSections(markdown: string): string[] {
  return FIVE_SECTIONS.filter((s) => !s.match.test(markdown)).map((s) => s.title);
}

/** Add any missing section as an explicit "not recorded" heading, never inventing content. */
export function ensureFiveSections(markdown: string): { text: string; added: string[] } {
  const added = missingSections(markdown);
  if (!added.length) return { text: markdown, added };
  const tail = added.map((t) => `**${t}:** مش متسجل في السجلات المتاحة.`).join("\n\n");
  return { text: `${markdown.trim()}\n\n${tail}`, added };
}

/** Full guard: scrub evasion always; enforce the five sections only for a first conversation diagnosis. */
export function guardInquiryMarkdown(markdown: string, opts: { requireSections: boolean }): { text: string; evasionRemoved: number; sectionsAdded: string[] } {
  const s = scrubEvasion(markdown);
  if (!opts.requireSections) return { text: s.text, evasionRemoved: s.removed, sectionsAdded: [] };
  const f = ensureFiveSections(s.text);
  return { text: f.text, evasionRemoved: s.removed, sectionsAdded: f.added };
}

/** First diagnosis of a conversation = diagnostic question and no earlier assistant turn already gave the five sections. */
export function needsFiveSections(a: { inquiryType: string | null; hasFocusedConversation: boolean; ambiguous: boolean; priorAssistantTurns: string[] }): boolean {
  if (a.ambiguous) return false;
  const diagnostic = a.inquiryType === "bot_reply" || (a.inquiryType === null && a.hasFocusedConversation);
  if (!diagnostic) return false;
  return !a.priorAssistantTurns.some((t) => missingSections(t).length === 0);
}
