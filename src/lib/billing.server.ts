// AI billing lifecycle (server-only): hold → call provider → settle on measured usage, or release on failure.
// All money math runs inside PostgreSQL (ai_hold / ai_settle / ai_release); this module only orchestrates.
import type { Database } from "@/integrations/supabase/types";

export class InsufficientBalanceError extends Error {
  constructor() { super("نفد رصيد الذكاء الاصطناعي — اشحن المحفظة لاستئناف الردود الآلية"); this.name = "InsufficientBalanceError"; }
}

export interface BillScope { workspace_id: string; system: Database["public"]["Enums"]["business_system"] | null }
export interface MeasuredUsage { model: string; inputTokens: number | null; outputTokens: number | null }

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/**
 * Wrap one paid AI call. `key` must be stable per logical operation so retries reuse the same hold
 * and can never charge twice. Throws InsufficientBalanceError before calling the provider when unfunded.
 */
export async function billedAiCall<T>(
  scope: BillScope,
  op: { operation: string; key: string; reference?: string | null; estInputTokens?: number; estOutputTokens?: number; target?: { provider: string; model: string } },
  run: () => Promise<T>,
  usageOf: (r: T) => MeasuredUsage | null | undefined,
): Promise<T> {
  const db = await admin();
  let target = op.target;
  if (!target) {
    const { resolveAi } = await import("@/core/ai/lovable.server");
    const ai = await resolveAi();
    if (!ai) throw new Error("مزود الذكاء الاصطناعي غير متاح");
    target = { provider: ai.provider, model: ai.model };
  }
  const h = await db.rpc("ai_hold", {
    _ws: scope.workspace_id, _key: op.key, _operation: op.operation, _provider: target.provider, _model: target.model,
    _est_input: op.estInputTokens ?? 40_000, _est_output: op.estOutputTokens ?? 4_000,
    ...(scope.system ? { _system: scope.system } : {}), ...(op.reference ? { _reference: op.reference } : {}),
  });
  if (h.error) {
    if (h.error.message.includes("insufficient_balance")) throw new InsufficientBalanceError();
    throw new Error(`تعذر حجز رصيد العملية: ${h.error.message}`);
  }
  const hold = h.data as { id: string; status: string };
  if (hold.status !== "held") {
    // Same key already closed (retry after success/failure). Re-running would bill nothing; refuse to call again unpaid.
    throw new Error("هذه العملية سبق تنفيذها أو إلغاؤها");
  }
  let result: T;
  try {
    result = await run();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const r = await db.rpc("ai_release", { _hold: hold.id, _reason: msg.slice(0, 400), _status: "failed" });
    if (r.error) console.error("ai_release failed", r.error.message);
    throw e;
  }
  const u = usageOf(result);
  if (u && u.inputTokens != null && u.outputTokens != null) {
    const s = await db.rpc("ai_settle", { _hold: hold.id, _input: u.inputTokens, _output: u.outputTokens });
    if (s.error) console.error("ai_settle failed (hold stays until stale release)", s.error.message);
  } else {
    // Provider didn't report usage: never charge an estimate as if it were measured.
    const r = await db.rpc("ai_release", { _hold: hold.id, _reason: "المزوّد لم يُرجع بيانات الاستهلاك", _status: "unmetered" });
    if (r.error) console.error("ai_release failed", r.error.message);
  }
  return result;
}
