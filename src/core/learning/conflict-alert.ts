import type { Source } from "@/core/response";

export interface ConflictAlert {
  detected: true;
  reason: string;
  reply_a: string;
  reply_b: string;
  source_a?: string;
  source_b?: string;
}

/** Model output is untrusted: only references actually offered to the writer may be persisted. */
export function parseConflictAlert(raw: unknown, sources: Pick<Source, "id">[]): ConflictAlert | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (r["detected"] !== true) return null;
  const text = (key: string) => typeof r[key] === "string" ? r[key].trim().slice(0, 4000) : "";
  const reason = text("reason"), a = text("reply_a"), b = text("reply_b");
  if (!reason || !a || !b || a === b) return null;
  const validId = (key: string) => sources.find((s) => s.id === r[key])?.id;
  const sa = validId("source_a"), sb = validId("source_b");
  return { detected: true, reason, reply_a: a, reply_b: b, ...(sa ? { source_a: sa } : {}), ...(sb ? { source_b: sb } : {}) };
}

export function approvedConflictBody(choice: "a" | "b" | "merge", a: string, b: string, merged: string): string {
  const body = (choice === "a" ? a : choice === "b" ? b : merged).trim();
  if (!body) throw new Error("اكتب الرد المعتمد قبل الحفظ");
  return body;
}