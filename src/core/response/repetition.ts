/** Chronological, delivered-message-only repetition analysis. No database or AI dependencies. */
export interface RepetitionMessage { direction: string; body: string }
export interface RepetitionResult { decision: "normal" | "clarify" | "hold"; answeredRepeats: number }
export const REPETITION_HOLD_REASON = "تكرار العميل لنفس الرسالة دون تفاعل — تم إيقاف الرد";

/** Conservative spelling normalization, not fuzzy semantic matching (numbers/negation stay distinct). */
export function normalizeRepetitionText(text: string): string {
  return text.normalize("NFKC").toLowerCase()
    .replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[!?؟،,؛;]+/g, " ").replace(/\s+/g, " ").trim();
}

/** history excludes the current inbound; any different inbound resets the current streak. */
export function analyzeRepetition(history: readonly RepetitionMessage[], currentMessage: string): RepetitionResult {
  const current = normalizeRepetitionText(currentMessage);
  if (!current) return { decision: "normal", answeredRepeats: 0 };
  let answeredRepeats = 0;
  let replied = false;
  for (let i = history.length - 1; i >= 0; i--) {
    const message = history[i];
    if (!message || message.direction === "note") continue;
    if (message.direction === "outbound") {
      if (message.body.trim()) replied = true;
      continue;
    }
    if (message.direction !== "inbound") continue;
    if (normalizeRepetitionText(message.body) !== current) break;
    // Strictly interleaved: each repeated inbound must be followed by a delivered reply.
    if (!replied) break;
    answeredRepeats++;
    replied = false;
  }
  return { decision: answeredRepeats >= 2 ? "hold" : answeredRepeats === 1 ? "clarify" : "normal", answeredRepeats };
}

/** Safe, non-factual clarification: never replays greeting cards and consumes no AI credit. */
export function repetitionClarification(message: string, style: { language?: string | undefined; tone?: string | undefined; instructions?: string | undefined } = {}): string {
  const instructions = style.instructions ?? "";
  const formal = style.tone === "formal" || /رسمي|فصحى|formal/i.test(instructions);
  const arabic = /[\u0600-\u06ff]/.test(message) || (!/[a-z]/i.test(message) && !style.language?.startsWith("en"));
  if (!arabic) return formal
    ? "We have replied above. Could you please clarify which point you would like assistance with?"
    : "We replied just above. Was something unclear, or is there a specific question we can help with?";
  const egyptian = /egypt|eg|مصري/i.test(`${style.language ?? ""} ${instructions}`);
  if (egyptian && !formal) return "ردّينا على حضرتك فوق، هل في نقطة مش واضحة أو استفسار محدد نقدر نساعدك فيه؟";
  return formal
    ? "سبق أن أجبنا عن رسالتك بالأعلى. هل تتفضل بتوضيح النقطة التي ترغب في الاستفسار عنها؟"
    : "أجبنا عن رسالتك بالأعلى، هل هناك نقطة غير واضحة أو استفسار محدد يمكننا مساعدتك فيه؟";
}