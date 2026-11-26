// Event timeline for the store assistant (pure, tested in timeline.test.ts).
// Oldest first, each event carries seconds since the previous one, and guidance decisions carry the
// cards' titles + exact text inline so the assistant reads cause → effect without hunting for ids.

export type TimelineInput = {
  messages: { direction: string | null; body: string | null; created_at: string | null }[];
  drafts: { body: string | null; status: string | null; mode?: string | null; hold_reason: string | null; created_at: string | null; sent_at: string | null }[];
  decisions: { card_ids: unknown; decision: unknown; created_at: string | null }[];
  events: { event_type: string | null; status: string | null; error: string | null; created_at: string | null }[];
  cards: { id: string; title: string | null; text: string | null }[];
};

export type TimelineEvent = { at: string; seconds_after_previous: number | null; kind: string } & Record<string, unknown>;

/** A later message alone does not prove why a draft was cancelled. */
export function isStaleCancellation(status: string | null, reason: string | null): boolean {
  return (status === "cancelled" || status === "superseded") && (status === "superseded" || /newer inbound|stale.*cancel|superseded_by_newer_message|رسالة (?:أحدث|جديدة)/i.test(reason ?? ""));
}

/** Plain-language fate of one draft: sent, cancelled because a newer customer message arrived, held, or waiting. */
export function draftFate(d: TimelineInput["drafts"][number], messages: TimelineInput["messages"]): string {
  if (d.sent_at || d.status === "sent") return "اتبعت للعميل";
  const createdAt = d.created_at;
  const newer = createdAt ? messages.filter((m) => m.direction === "inbound" && m.created_at && m.created_at > createdAt).sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""))[0] : undefined;
  if (d.status === "cancelled" || d.status === "superseded") {
    if (isStaleCancellation(d.status, d.hold_reason) && newer?.created_at && d.created_at) {
      const s = Math.round((Date.parse(newer.created_at) - Date.parse(d.created_at)) / 1000);
      return `اتلغى قبل الإرسال — وصلت رسالة أحدث من العميل بعده بـ ${s} ثانية (superseded_by_newer_message)`;
    }
    return `اتلغى قبل الإرسال${d.hold_reason ? `: ${d.hold_reason}` : ""}`;
  }
  if (d.mode === "held" || d.mode === "human") return `اتعلق ومتبعتش: ${d.hold_reason ?? "السبب غير مسجل"}`;
  if (d.mode === "review") return "مستني موافقة صاحب المتجر";
  return d.status ?? "غير مسجل";
}

export function buildTimeline(i: TimelineInput): TimelineEvent[] {
  const byId = new Map(i.cards.map((c) => [c.id, c]));
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const rows: { at: string; kind: string; [k: string]: unknown }[] = [
    ...i.messages.map((m) => ({ at: m.created_at ?? "", kind: m.direction === "inbound" ? "customer_message" : "sent_message", text: m.body ?? "" })),
    ...i.drafts.map((d) => ({ at: d.created_at ?? "", kind: "reply_draft", status: d.status, hold_reason: d.hold_reason, fate: draftFate(d, i.messages), text: d.body ?? "" })),
    ...i.decisions.map((g) => ({ at: g.created_at ?? "", kind: "guidance_decision", decision: g.decision,
      cards: ids(g.card_ids).map((id) => { const c = byId.get(id); return { id, title: c?.title ?? "(بطاقة غير موجودة دلوقتي)", text: c?.text ?? "" }; }) })),
    ...i.events.map((e) => ({ at: e.created_at ?? "", kind: "engine_event", event: e.event_type, status: e.status, error: e.error })),
  ].filter((x) => x.at).sort((a, b) => a.at.localeCompare(b.at));
  let prev: number | null = null;
  return rows.map((r) => {
    const t = Date.parse(r.at);
    const gap = prev === null || Number.isNaN(t) ? null : Math.round((t - prev) / 1000);
    if (!Number.isNaN(t)) prev = t;
    return { ...r, seconds_after_previous: gap };
  });
}

/** Why the bot is stopped now, in plain words. */
export function stopExplanation(c: { status: string | null; auto_reply_paused: boolean | null; pause_reason: string | null }): string {
  if (c.status === "needs_human") return `المحادثة متحولة لبشري (needs_human)${c.pause_reason ? ` — السبب: ${c.pause_reason}` : ""}`;
  if (c.auto_reply_paused) return `الرد الآلي متوقف${c.pause_reason ? ` — السبب: ${c.pause_reason}` : " — السبب غير مسجل"}`;
  return "الرد الآلي شغال";
}
