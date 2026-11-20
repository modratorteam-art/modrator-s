// Provider cost sync (server-only). Pulls ACTUAL cost (Organization Costs API) and token usage (Completions Usage API)
// for the same complete-day window with the admin-managed OpenAI Admin key, computes cost per 1M input/output tokens
// per model, and approves those rates as "provider_actual". Partial/mismatched data never replaces approved rates.
// Every attempt is recorded in ai_provider_sync_runs; one success per period (unique index) prevents duplicate updates.
import { computeModelCosts, parseCostPage, parseUsagePage, ratesToApprove, syncWindow, type CostLine, type UsageLine, type Window } from "@/core/billing/openai-cost";

type Admin = typeof import("@/integrations/supabase/client.server").supabaseAdmin;
export interface SyncResult { status: "success" | "failed" | "skipped" | "insufficient_data" | "unavailable"; reason: string; staleReleased: number }

const BASE = "https://api.openai.com/v1/organization";

async function pages<T>(key: string, path: string, w: Window, extra: string, parse: (j: any) => T[]): Promise<T[]> {
  const out: T[] = [];
  let page: string | null = null;
  for (let i = 0; i < 20; i++) {
    const url: string = `${BASE}/${path}?start_time=${w.start}&end_time=${w.end}&bucket_width=1d&limit=31${extra}${page ? `&page=${encodeURIComponent(page)}` : ""}`;
    const res: Response = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      const m = (() => { try { return JSON.parse(body)?.error?.message as string; } catch { return ""; } })();
      throw new Error(`OpenAI ${path} → HTTP ${res.status}${m ? `: ${m.slice(0, 160)}` : ""}`);
    }
    const j: any = await res.json();
    out.push(...parse(j));
    if (!j.has_more || !j.next_page) return out;
    page = j.next_page;
  }
  throw new Error(`OpenAI ${path}: صفحات أكثر من المتوقع`);
}

export async function runPricingSync(db: Admin, trigger: "scheduler" | "manual"): Promise<SyncResult> {
  const w = syncWindow(new Date());
  const periodStart = new Date(w.start * 1000).toISOString(), periodEnd = new Date(w.end * 1000).toISOString();
  const done = await db.from("ai_provider_sync_runs").select("id").eq("status", "success").eq("period_end", periodEnd).maybeSingle();
  if (done.data) {
    await db.from("ai_provider_sync_runs").insert({ trigger, status: "skipped", period_start: periodStart, period_end: periodEnd, error: "تمت مزامنة هذه الفترة بنجاح من قبل؛ لم تُحدَّث الأسعار مرة ثانية", finished_at: new Date().toISOString() });
    const rel = await db.rpc("release_stale_ai_holds", { _limit: 500 });
    return { status: "skipped", reason: "تمت مزامنة هذه الفترة من قبل", staleReleased: Number(rel.data ?? 0) };
  }
  const ins = await db.from("ai_provider_sync_runs").insert({ trigger, status: "running", period_start: periodStart, period_end: periodEnd }).select("id").single();
  if (ins.error) {
    const reason = ins.error.code === "23505" ? "دورة مزامنة أخرى قيد التشغيل" : ins.error.message;
    await db.from("ai_provider_sync_runs").insert({ trigger, status: "skipped", error: reason, finished_at: new Date().toISOString() });
    return { status: "skipped", reason, staleReleased: 0 };
  }
  let staleReleased = 0;
  let out: { status: SyncResult["status"]; reason: string };
  let details: Record<string, unknown> = {};
  try {
    const rel = await db.rpc("release_stale_ai_holds", { _limit: 500 });
    staleReleased = Number(rel.data ?? 0);
    const { getOpenAiKey } = await import("./openai-keys.server");
    const key = await getOpenAiKey("admin");
    if (!key) {
      out = { status: "unavailable", reason: "مفتاح OpenAI Admin غير محفوظ أو معطّل؛ لم تُجلب تكلفة ولم تتغير الأسعار" };
    } else {
      const [costs, usage] = await Promise.all([
        pages<CostLine>(key, "costs", w, "&group_by=line_item", parseCostPage),
        pages<UsageLine>(key, "usage/completions", w, "&group_by=model", parseUsagePage),
      ]);
      const report = computeModelCosts(w, costs, usage);
      const st = await db.from("billing_settings").select("openai_chat_model").eq("id", 1).single();
      const approve = ratesToApprove(report.models, [st.data?.openai_chat_model ?? ""].filter(Boolean));
      details = { window: { start: periodStart, end: periodEnd }, models: report.models, unattributed: report.unattributed, issues: report.issues, approved: approve };
      if (!approve.length) {
        out = { status: "insufficient_data", reason: `لا توجد بيانات كافية ومتطابقة لاعتماد سعر؛ احتُفظ بآخر سعر معتمد. ${report.issues.join(" · ")}`.trim() };
      } else {
        const now = new Date().toISOString();
        for (const r of approve) {
          const c = await db.from("ai_model_rates").update({ effective_to: now }).eq("provider", "openai").eq("model", r.model).is("effective_to", null);
          if (c.error) throw new Error(c.error.message);
          const n = await db.from("ai_model_rates").insert({ provider: "openai", model: r.model, input_usd_per_m: r.input, output_usd_per_m: r.output, price_source: "provider_actual", effective_from: now,
            note: `OpenAI actual ${periodStart.slice(0, 10)} → ${periodEnd.slice(0, 10)}${r.from !== r.model ? ` (from ${r.from})` : ""}` });
          if (n.error) throw new Error(n.error.message);
        }
        const skipped = report.models.filter((m) => !m.valid).length;
        out = { status: "success", reason: `اعتُمدت أسعار ${approve.length} نموذج من التكلفة الفعلية${skipped ? `؛ ${skipped} نموذج ببيانات ناقصة احتفظ بسعره السابق` : ""}${report.unattributed.length ? "؛ توجد تكاليف غير قابلة للتحديد" : ""}` };
      }
    }
  } catch (e) {
    out = { status: "failed", reason: (e instanceof Error ? e.message : String(e)).slice(0, 400) };
  }
  const now = new Date().toISOString();
  await db.from("ai_provider_sync_runs").update({ status: out.status, error: out.reason, finished_at: now, details: { ...details, stale_holds_released: staleReleased } as any }).eq("id", ins.data.id);
  await db.from("billing_settings").update({ last_sync_status: out.status, ...(out.status === "success" ? { last_sync_at: now, cost_source: "provider_actual" } : {}) }).eq("id", 1);
  return { ...out, staleReleased };
}
