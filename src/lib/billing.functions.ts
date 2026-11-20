// Billing server functions: workspace wallet (members) and platform finance admin (platform_admin only).
// Money changes only through PostgreSQL functions; admin role is verified through the caller's own client first.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const ws = z.object({ workspaceId: z.string().uuid() });
const BUCKET = "chat-media";
const RECEIPT_MAX = 5 * 1024 * 1024;
const RECEIPT_MIME = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

async function requireMember(db: any, workspaceId: string, userId: string) {
  const r = await db.rpc("is_workspace_member", { _ws: workspaceId, _user: userId });
  if (r.error || !r.data) throw new Error("لا تملك صلاحية الوصول لهذا الحساب");
}
async function requirePlatformAdmin(db: any) {
  const r = await db.rpc("is_platform_admin");
  if (r.error || !r.data) throw new Error("هذه الصفحة لمدير المنصة فقط");
}
async function admin() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
const must = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data; };

/** Start of today / this month in Africa/Cairo, as UTC ISO strings. */
function cairoBounds(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const g = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const offsetH = g("hour") - now.getUTCHours();
  const off = ((offsetH + 36) % 24) - 12;
  const day = new Date(Date.UTC(g("year"), g("month") - 1, g("day")) - off * 3600_000);
  const month = new Date(Date.UTC(g("year"), g("month") - 1, 1) - off * 3600_000);
  return { day: day.toISOString(), month: month.toISOString() };
}

// ---------------- Workspace wallet ----------------

export const getWallet = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    await requireMember(db, data.workspaceId, context.userId);
    const b = cairoBounds();
    const [acc, st, nums, ledger, charges, deps, sup, month] = await Promise.all([
      db.from("ai_accounts").select("*").eq("workspace_id", data.workspaceId).maybeSingle(),
      db.from("billing_settings").select("min_deposit_egp, pricing_enabled").eq("id", 1).single(),
      db.rpc("active_cash_numbers"),
      db.from("ai_ledger").select("*").eq("workspace_id", data.workspaceId).order("created_at", { ascending: false }).limit(50),
      db.from("ai_usage_charges").select("id, created_at, operation, model, funding, status, input_tokens, output_tokens, user_charge_egp, support_percent, rady_ads_support_egp, balance_after, trial_tokens_used, failure_reason").eq("workspace_id", data.workspaceId).order("created_at", { ascending: false }).limit(50),
      db.from("deposit_requests").select("id, amount_egp, status, rejection_reason, created_at, reviewed_at").eq("workspace_id", data.workspaceId).order("created_at", { ascending: false }).limit(10),
      db.from("workspace_support_codes").select("code, support_percent, activated_at, status").eq("workspace_id", data.workspaceId).eq("status", "active").maybeSingle(),
      db.from("ai_usage_charges").select("created_at, user_charge_egp, input_tokens, output_tokens, status").eq("workspace_id", data.workspaceId).gte("created_at", b.month).limit(5000),
    ]);
    const a = must(acc);
    const sum = (rows: any[]) => rows.reduce((t, r) => ({ egp: t.egp + Number(r.user_charge_egp), ops: t.ops + (r.status === "settled" ? 1 : 0), tokens: t.tokens + Number(r.input_tokens ?? 0) + Number(r.output_tokens ?? 0) }), { egp: 0, ops: 0, tokens: 0 });
    const m = must(month) ?? [];
    return {
      account: a ? {
        balance: Number(a.balance_egp), held: Number(a.held_egp), available: Number(a.balance_egp) - Number(a.held_egp),
        trialTokens: Number(a.trial_tokens_remaining), trialHeld: Number(a.trial_tokens_held), trialGranted: Number(a.trial_tokens_granted),
        supportPercent: Number(a.support_percent), totalDeposits: Number(a.total_deposits_egp), totalCharged: Number(a.total_charged_egp), totalSupport: Number(a.total_support_egp),
      } : null,
      settings: must(st)!,
      cashNumbers: must(nums) ?? [],
      ledger: must(ledger) ?? [],
      charges: must(charges) ?? [],
      deposits: must(deps) ?? [],
      support: must(sup),
      summary: { today: sum(m.filter((r) => r.created_at >= b.day)), month: sum(m) },
    };
  });

export const createDeposit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    workspaceId: z.string().uuid(), amount: z.number().positive().max(1_000_000), cashNumberId: z.string().uuid().nullable(),
    senderNumber: z.string().trim().max(30).regex(/^[0-9+\s-]*$/, "رقم غير صالح"), fileBase64: z.string().min(10), mime: z.string(),
  }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const r = await db.rpc("has_workspace_role", { _ws: data.workspaceId, _user: context.userId, _roles: ["owner", "admin"] });
    if (!r.data) throw new Error("طلب الشحن متاح لمالك الحساب أو المدير فقط");
    if (!RECEIPT_MIME.includes(data.mime)) throw new Error("الإيصال يجب أن يكون صورة أو PDF");
    const bytes = Uint8Array.from(atob(data.fileBase64), (c) => c.charCodeAt(0));
    if (bytes.byteLength > RECEIPT_MAX) throw new Error("حجم الإيصال أكبر من 5 ميجابايت");
    const ext = data.mime === "application/pdf" ? "pdf" : data.mime.split("/")[1];
    const path = `receipts/${data.workspaceId}/${crypto.randomUUID()}.${ext}`;
    const adm = await admin();
    const up = await adm.storage.from(BUCKET).upload(path, bytes, { contentType: data.mime });
    if (up.error) throw new Error(`تعذر رفع الإيصال: ${up.error.message}`);
    const d = await db.rpc("create_deposit_request", { _ws: data.workspaceId, _amount: data.amount, _cash_number: data.cashNumberId as string, _sender: data.senderNumber, _receipt_path: path });
    if (d.error) {
      await adm.storage.from(BUCKET).remove([path]);
      const m = d.error.message;
      if (m.includes("below_minimum")) throw new Error(`أقل مبلغ للشحن ${m.match(/[\d.]+/)?.[0] ?? ""} جنيه`);
      if (m.includes("too_many_pending")) throw new Error("لديك طلبات شحن معلقة؛ انتظر مراجعتها");
      throw new Error(`تعذر إنشاء الطلب: ${m}`);
    }
    return { id: d.data.id };
  });

export const activateSupportCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), code: z.string().trim().min(3).max(32) }))
  .handler(async ({ data, context }) => {
    const r = await context.supabase.rpc("activate_support_code", { _ws: data.workspaceId, _code: data.code });
    if (r.error) {
      const { supportErrorMessage } = await import("@/core/billing/pricing");
      throw new Error(supportErrorMessage(r.error.message));
    }
    return { percent: Number(r.data.support_percent) };
  });

// ---------------- Platform admin ----------------

export const getPlatformRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const r = await context.supabase.rpc("is_platform_admin");
    return { isAdmin: !!r.data };
  });

export const adminPricing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const db = context.supabase;
    const { resolveAi } = await import("@/core/ai/lovable.server");
    const [s, rates, runs, ai, lastOk] = await Promise.all([
      db.from("billing_settings").select("*").eq("id", 1).single(),
      db.from("ai_model_rates").select("*").order("effective_from", { ascending: false }).limit(100),
      db.from("ai_provider_sync_runs").select("*").order("started_at", { ascending: false }).limit(10),
      resolveAi().catch(() => null),
      db.from("ai_provider_sync_runs").select("*").not("details->models", "is", null).order("started_at", { ascending: false }).limit(1).maybeSingle(),
    ]);
    const { keyStatuses } = await import("./openai-keys.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const cron = await supabaseAdmin.rpc("pricing_cron_status");
    return {
      settings: must(s)!, rates: must(rates) ?? [], runs: must(runs) ?? [], keys: await keyStatuses(), cron: (cron.data ?? null) as any,
      lastReport: lastOk.data ?? null,
      activeModel: ai ? { provider: ai.provider, model: ai.model, transcribeModel: ai.transcribeModel } : null,
    };
  });

export const saveBillingSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    margin_percent: z.number().min(0).max(1000), usd_to_egp: z.number().positive().max(10000), min_deposit_egp: z.number().min(0).max(100000),
    pricing_enabled: z.boolean(), default_trial_tokens: z.number().int().min(0).max(100_000_000),
    hold_input_tokens: z.number().int().positive().max(2_000_000), hold_output_tokens: z.number().int().positive().max(500_000),
    min_hold_egp: z.number().min(0).max(1000), max_support_percent: z.number().min(0).max(100),
  }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    if (data.pricing_enabled) {
      const { resolveAi } = await import("@/core/ai/lovable.server");
      const ai = await resolveAi();
      if (!ai) throw new Error("لا يوجد مزود تشغيل مضبوط");
      const r = await context.supabase.from("ai_model_rates").select("id").eq("provider", ai.provider).eq("model", ai.model).is("effective_to", null).maybeSingle();
      if (!r.data) throw new Error("أضف سعرًا معتمدًا للموديل الحالي قبل تفعيل التسعير");
    }
    must(await context.supabase.from("billing_settings").update({ ...data, updated_by: context.userId, updated_at: new Date().toISOString() }).eq("id", 1).select("id"));
    return { ok: true };
  });

export const addModelRate = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    provider: z.string().trim().min(1).max(60), model: z.string().trim().min(1).max(120),
    input_usd_per_m: z.number().min(0).max(10000), output_usd_per_m: z.number().min(0).max(10000),
    price_source: z.enum(["configured_rate", "estimated"]), note: z.string().max(300).nullable(),
  }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    // Archive: close the current rate, then insert the new one. Past operations keep their own snapshot.
    const adm = await admin();
    const now = new Date().toISOString();
    must(await adm.from("ai_model_rates").update({ effective_to: now }).eq("provider", data.provider).eq("model", data.model).is("effective_to", null).select("id"));
    must(await adm.from("ai_model_rates").insert({ ...data, effective_from: now, created_by: context.userId }).select("id"));
    return { ok: true };
  });

export const syncPricingNow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { runPricingSync } = await import("./pricing-sync.server");
    return runPricingSync(await admin(), "manual");
  });

export const adminFinance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const adm = await admin();
    const [accs, deps, charges] = await Promise.all([
      adm.from("ai_accounts").select("balance_egp, held_egp"),
      adm.from("deposit_requests").select("amount_egp, status, created_at"),
      adm.from("ai_usage_charges").select("created_at, status, funding, price_source, gross_charge_egp, user_charge_egp, rady_ads_support_egp, uncollected_egp, provider_cost_usd, estimated_cost_usd, usd_to_egp").limit(100000),
    ]);
    const A = must(accs) ?? [], D = must(deps) ?? [], C = must(charges) ?? [];
    const n = (v: unknown) => Number(v ?? 0);
    const months = new Map<string, any>();
    const mk = (iso: string) => iso.slice(0, 7);
    const bucket = (k: string) => { if (!months.has(k)) months.set(k, { month: k, deposits: 0, charged: 0, support: 0, gross: 0, actualCostUsd: 0, estimatedCostUsd: 0, unknownCostOps: 0 }); return months.get(k); };
    for (const d of D) if (d.status === "approved") bucket(mk(d.created_at)).deposits += n(d.amount_egp);
    let actualUsd = 0, estUsd = 0, unknownCost = 0, ok = 0, failed = 0, unpriced = 0;
    for (const c of C) {
      const b = bucket(mk(c.created_at));
      if (c.status === "settled") ok++; else failed++;
      if (c.status === "settled" && c.price_source === "unavailable") unpriced++;
      b.charged += n(c.user_charge_egp); b.support += n(c.rady_ads_support_egp); b.gross += n(c.gross_charge_egp);
      if (c.status === "settled") {
        if (c.provider_cost_usd != null) { actualUsd += n(c.provider_cost_usd); b.actualCostUsd += n(c.provider_cost_usd); }
        else { unknownCost++; b.unknownCostOps++; if (c.estimated_cost_usd != null) { estUsd += n(c.estimated_cost_usd); b.estimatedCostUsd += n(c.estimated_cost_usd); } }
      }
    }
    const sum = (rows: any[], f: string) => rows.reduce((t, r) => t + n(r[f]), 0);
    const charged = sum(C, "user_charge_egp"), support = sum(C, "rady_ads_support_egp"), gross = sum(C, "gross_charge_egp");
    return {
      deposits: { approved: sum(D.filter((d) => d.status === "approved"), "amount_egp"), pending: sum(D.filter((d) => d.status === "pending"), "amount_egp"),
        approvedCount: D.filter((d) => d.status === "approved").length, rejectedCount: D.filter((d) => d.status === "rejected").length, pendingCount: D.filter((d) => d.status === "pending").length },
      balances: { paid: sum(A, "balance_egp"), held: sum(A, "held_egp") },
      ai: { charged, support, gross, netAfterSupport: charged, uncollected: sum(C, "uncollected_egp"), ok, failed, unpriced },
      cost: { actualUsd, estimatedUsd: estUsd, opsWithoutActualCost: unknownCost, profitAvailable: unknownCost === 0 && ok > 0 },
      months: [...months.values()].sort((a, b) => b.month.localeCompare(a.month)),
    };
  });

async function emailsFor(ids: string[]) {
  const adm = await admin();
  const out = new Map<string, string>();
  const res = await adm.auth.admin.listUsers({ perPage: 1000 });
  for (const u of res.data?.users ?? []) if (ids.includes(u.id)) out.set(u.id, u.email ?? "");
  return out;
}

export const adminPayments = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ status: z.enum(["pending", "approved", "rejected", "all"]) }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const adm = await admin();
    let q = adm.from("deposit_requests").select("*, workspaces(name)").order("created_at", { ascending: false }).limit(200);
    if (data.status !== "all") q = q.eq("status", data.status);
    const rows = must(await q) ?? [];
    const ids = [...new Set(rows.map((r) => r.user_id))];
    const [emails, profiles] = await Promise.all([emailsFor(ids), adm.from("profiles").select("id, display_name").in("id", ids.length ? ids : ["00000000-0000-0000-0000-000000000000"])]);
    const names = new Map((profiles.data ?? []).map((p) => [p.id, p.display_name]));
    return rows.map((r) => ({ ...r, email: emails.get(r.user_id) ?? null, user_name: names.get(r.user_id) ?? null, workspace_name: (r.workspaces as { name: string } | null)?.name ?? null }));
  });

export const receiptUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    // Admins or members of the requesting workspace (RLS on deposit_requests decides visibility).
    const d = must(await context.supabase.from("deposit_requests").select("receipt_path").eq("id", data.id).maybeSingle());
    if (!d) throw new Error("الطلب غير موجود");
    const r = await (await admin()).storage.from(BUCKET).createSignedUrl(d.receipt_path, 300);
    if (r.error || !r.data) throw new Error("تعذر فتح الإيصال");
    return { url: r.data.signedUrl };
  });

export const reviewPayment = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid(), action: z.enum(["approve", "reject"]), reason: z.string().max(500).optional() }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const r = data.action === "approve"
      ? await context.supabase.rpc("approve_payment_request", { _id: data.id })
      : await context.supabase.rpc("reject_payment_request", { _id: data.id, _reason: data.reason ?? "" });
    if (r.error) {
      const m = r.error.message;
      if (m.includes("own request")) throw new Error("لا يمكنك اعتماد طلب شحن قدمته بنفسك");
      if (m.includes("reason required")) throw new Error("اكتب سبب الرفض");
      throw new Error(m);
    }
    return { status: r.data.status };
  });

const cashIn = z.object({ id: z.string().uuid().optional(), method: z.string().trim().min(1).max(40), number: z.string().trim().min(5).max(30), owner_name: z.string().trim().max(80).nullable(), internal_note: z.string().max(300).nullable(), is_active: z.boolean(), sort_order: z.number().int().min(0).max(999) });

export const adminCashNumbers = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    return must(await context.supabase.from("cash_numbers").select("*").order("sort_order").order("created_at")) ?? [];
  });
export const saveCashNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(cashIn)
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const { id, ...f } = data;
    must(id ? await context.supabase.from("cash_numbers").update(f).eq("id", id).select("id") : await context.supabase.from("cash_numbers").insert(f).select("id"));
    return { ok: true };
  });
export const deleteCashNumber = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const used = await context.supabase.from("deposit_requests").select("id").eq("cash_number_id", data.id).limit(1);
    // Numbers referenced by requests are deactivated, never deleted, to keep history.
    must(used.data?.length ? await context.supabase.from("cash_numbers").update({ is_active: false }).eq("id", data.id).select("id") : await context.supabase.from("cash_numbers").delete().eq("id", data.id).select("id"));
    return { deactivated: !!used.data?.length };
  });

export const adminAccounts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ search: z.string().max(100).optional() }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const adm = await admin();
    const [accs, wss] = await Promise.all([adm.from("ai_accounts").select("*"), adm.from("workspaces").select("id, name, owner_id, created_at")]);
    const W = must(wss) ?? [];
    const owners = [...new Set(W.map((w) => w.owner_id))];
    const [emails, profiles] = await Promise.all([emailsFor(owners), adm.from("profiles").select("id, display_name").in("id", owners.length ? owners : ["00000000-0000-0000-0000-000000000000"])]);
    const names = new Map((profiles.data ?? []).map((p) => [p.id, p.display_name]));
    const accMap = new Map((must(accs) ?? []).map((a) => [a.workspace_id, a]));
    const s = (data.search ?? "").trim().toLowerCase();
    return W.map((w) => {
      const a = accMap.get(w.id);
      return { workspaceId: w.id, workspace: w.name, ownerName: names.get(w.owner_id) ?? null, email: emails.get(w.owner_id) ?? null,
        balance: Number(a?.balance_egp ?? 0), held: Number(a?.held_egp ?? 0), available: Number(a?.balance_egp ?? 0) - Number(a?.held_egp ?? 0),
        trialTokens: Number(a?.trial_tokens_remaining ?? 0), charged: Number(a?.total_charged_egp ?? 0), support: Number(a?.total_support_egp ?? 0), supportPercent: Number(a?.support_percent ?? 0) };
    }).filter((r) => !s || [r.workspace, r.ownerName, r.email].some((x) => x?.toLowerCase().includes(s)));
  });

export const adjustBalance = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), kind: z.enum(["credit", "debit"]), amount: z.number().positive().max(1_000_000), note: z.string().trim().min(3).max(300), key: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const r = await context.supabase.rpc("admin_adjust_balance", { _ws: data.workspaceId, _kind: data.kind, _amount: data.amount, _note: data.note, _key: data.key });
    if (r.error) throw new Error(r.error.message.includes("insufficient") ? "الرصيد المتاح لا يكفي لهذا الخصم" : r.error.message);
    return { ok: true };
  });
export const setTrialTokens = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), tokens: z.number().int().min(0).max(100_000_000) }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    must(await context.supabase.rpc("admin_set_trial_tokens", { _ws: data.workspaceId, _tokens: data.tokens }));
    return { ok: true };
  });

export const adminSupportCodes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const adm = await admin();
    const [codes, uses] = await Promise.all([
      context.supabase.from("rady_support_codes").select("*").order("created_at", { ascending: false }),
      adm.from("workspace_support_codes").select("*, workspaces(name)").order("activated_at", { ascending: false }).limit(1000),
    ]);
    return { codes: must(codes) ?? [], uses: (must(uses) ?? []).map((u) => ({ ...u, workspace_name: (u.workspaces as { name: string } | null)?.name ?? null })) };
  });

export const saveSupportCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    id: z.string().uuid().optional(), code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{4,32}$/, "الكود: حروف إنجليزية كبيرة وأرقام و- فقط (4–32)").optional(),
    support_percent: z.number().gt(0).max(100), max_uses: z.number().int().positive().nullable(), expires_at: z.string().datetime().nullable(),
    note: z.string().max(300).nullable(), is_active: z.boolean(),
  }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const mx = must(await context.supabase.from("billing_settings").select("max_support_percent").eq("id", 1).single())!;
    if (data.support_percent > Number(mx.max_support_percent)) throw new Error(`أقصى نسبة دعم مسموحة ${mx.max_support_percent}%`);
    const { id, code, ...f } = data;
    if (id) { must(await context.supabase.from("rady_support_codes").update(f).eq("id", id).select("id")); return { ok: true }; }
    const gen = () => "RADY-" + Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
    const r = await context.supabase.from("rady_support_codes").insert({ ...f, code: code || gen(), created_by: context.userId }).select("code").single();
    if (r.error) throw new Error(r.error.code === "23505" ? "هذا الكود موجود بالفعل" : r.error.message);
    return { ok: true, code: r.data.code };
  });

export const archiveSupportCode = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    // Archive instead of delete: existing beneficiaries keep their support and history stays auditable.
    must(await context.supabase.from("rady_support_codes").update({ archived: true, is_active: false }).eq("id", data.id).select("id"));
    return { ok: true };
  });

export const revokeSupport = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), reason: z.string().trim().min(3).max(300) }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    must(await context.supabase.rpc("revoke_workspace_support", { _ws: data.workspaceId, _reason: data.reason }));
    return { ok: true };
  });
