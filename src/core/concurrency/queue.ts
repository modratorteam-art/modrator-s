// Consecutive customer messages (pure): which run may still be cancelled, which messages are still unanswered,
// and which message the queue must pick up next once the conversation is free.

export const SUPERSEDED_RUN_REASON = "أُلغيت المعالجة لأن العميل بعت رسالة أحدث، وهتتجاوب كل رسائله مع بعض";

/** Thrown inside a run when a newer customer message arrived before the point of no return. */
export class SupersededRunError extends Error {
  constructor() { super(SUPERSEDED_RUN_REASON); this.name = "SupersededRunError"; }
}

export const isSupersededRun = (e: unknown): boolean =>
  e instanceof SupersededRunError || (e instanceof Error && (e.name === "AbortError" || e.name === "SupersededRunError"));

export type RunPhase = "processing" | "point_of_no_return";
export interface ActiveRun { readonly id: string; readonly signal: AbortSignal; phase(): RunPhase; markNoReturn(): void; finish(): void }

/** In-memory registry of the run currently working on each conversation (per server instance). */
export class ProcessingRegistry {
  private runs = new Map<string, { id: string; controller: AbortController; phase: RunPhase }>();
  private seq = 0;

  /** Starts a run; a previous run of the same conversation still before the point of no return is aborted. */
  start(conversationId: string): ActiveRun {
    this.interrupt(conversationId);
    const entry = { id: `${conversationId}:${++this.seq}`, controller: new AbortController(), phase: "processing" as RunPhase };
    this.runs.set(conversationId, entry);
    return {
      id: entry.id,
      signal: entry.controller.signal,
      phase: () => entry.phase,
      markNoReturn: () => { entry.phase = "point_of_no_return"; },
      finish: () => { if (this.runs.get(conversationId) === entry) this.runs.delete(conversationId); },
    };
  }

  /** A new customer message arrived: cancel the running work unless it is already sending. */
  interrupt(conversationId: string): "aborted" | "protected" | "idle" {
    const cur = this.runs.get(conversationId);
    if (!cur) return "idle";
    if (cur.phase === "point_of_no_return") return "protected";
    cur.controller.abort(new SupersededRunError());
    this.runs.delete(conversationId);
    return "aborted";
  }

  active(conversationId: string): RunPhase | null { return this.runs.get(conversationId)?.phase ?? null }
}

export const processingRegistry = new ProcessingRegistry();

export interface QueueMessage { id: string; direction: string; body: string | null }

/** Every customer message since the last reply that actually went out, oldest first (current one included). */
export function unansweredInbound(chronological: readonly QueueMessage[], currentId?: string | null): QueueMessage[] {
  const upto = currentId ? chronological.findIndex((m) => m.id === currentId) : chronological.length - 1;
  const end = upto < 0 ? chronological.length - 1 : upto;
  const out: QueueMessage[] = [];
  for (let i = end; i >= 0; i--) {
    const m = chronological[i]!;
    if (m.direction === "outbound") break;
    if (m.direction === "inbound") out.unshift(m);
  }
  return out;
}

/** One combined customer message for the engine, in the order the customer wrote them. */
export const combinedText = (msgs: readonly QueueMessage[]): string =>
  msgs.map((m) => (m.body ?? "").trim()).filter(Boolean).join("\n");

/** The message the queue must process next: the newest customer message, when it is unanswered and unhandled. */
export function nextPendingInbound(chronological: readonly QueueMessage[], handledIds: ReadonlySet<string>): QueueMessage | null {
  const pending = unansweredInbound(chronological);
  const last = pending[pending.length - 1];
  return last && !handledIds.has(last.id) ? last : null;
}

/** Rejects as soon as the signal aborts, so a cancelled paid call stops waiting (and its hold is released). */
export function abortable<T>(signal: AbortSignal | undefined, work: () => Promise<T>): Promise<T> {
  if (!signal) return work();
  if (signal.aborted) return Promise.reject(signal.reason ?? new SupersededRunError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new SupersededRunError());
    signal.addEventListener("abort", onAbort, { once: true });
    work().then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}
