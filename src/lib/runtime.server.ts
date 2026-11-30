// Architecture runtime (server-only). The sandbox runs this exact pipeline; only the side-effect boundary differs:
// mode "sandbox" never sends to Meta and never writes orders. Not wired to live webhooks until the pilot gate opens.
import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import { verifyClaims, type FactPack } from "@/core/runtime/claims";
import { canSendAutomatic, isBlocker, planDataSteps } from "@/core/runtime/guards";
import { HUMAN_INTENTS, INTENT_LABEL, MIN_CONFIDENCE, parseIntent, type Intent } from "@/core/runtime/intent";

export interface TraceStep { code: string; label: string; status: "ok" | "skipped" | "warning" | "failed"; ms: number; detail?: string }
export interface RunResult {
  versionId: string; versionStatus: string; intent: Intent | null; intentLabel: string | null; confidence: number;
  outcome: "reply" | "clarify" | "human" | "fallback"; reply: string; draftBeforeCheck: string | null;
  issues: { kind: string; value: string; action: string }[]; facts: { name: string; price: number | null; variants: { name: string; price: number | null; stock: number | null }[] }[];
  trace: TraceStep[]; totalMs: number;
}

const FALLBACK = "شكرًا لتواصلك! سيرد عليك أحد أفراد فريقنا خلال وقت قصير.";
const CLARIFY = "ممكن توضح لي أكثر تقصد أي منتج أو أي خدمة؟ عشان أفيدك بدقة.";

async function ai(instructions: string, prompt: string, scope: { workspace_id: string; system: any }, key: string) {
  const { resolveAi } = await import("@/core/ai/lovable.server");
  const { billedAiCall } = await import("./billing.server");
  const r = await resolveAi();
  if (!r) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const opts = (r.provider === "lovable" ? { openai: { store: false, forceReasoning: true, reasoningEffort: "low" } } : { openai: { store: false } }) as any;
  return billedAiCall(scope, { operation: "architecture_run", key, estInputTokens: 3000, estOutputTokens: 600, target: { provider: r.provider, model: r.model } }, async () => {
    const res = streamText({ model: r.client.responses(r.model), instructions, prompt, maxRetries: 0, providerOptions: opts });
    const text = (await res.text).trim();
    const u = await Promise.resolve(res.usage).catch(() => null);
    return { text, usage: { model: r.model, inputTokens: u?.inputTokens ?? null, outputTokens: u?.outputTokens ?? null } };
  }, (x) => x.usage);
}

export async function runArchitecture(db: any, workspaceId: string, message: string, mode: "sandbox" | "live"): Promise<RunResult> {
  const t0 = Date.now(); const trace: TraceStep[] = [];
  const step = async <T>(code: string, label: string, f: () => Promise<T>): Promise<T | null> => {
    const s = Date.now();
    try { const v = await f(); trace.push({ code, label, status: "ok", ms: Date.now() - s }); return v; }
    catch (e) {
      trace.push({ code, label, status: isBlocker(code) ? "failed" : "warning", ms: Date.now() - s, detail: e instanceof Error ? e.message : String(e) });
      if (isBlocker(code)) throw Object.assign(new Error("blocker"), { blocker: code });
      return null;
    }
  };
  const ws = (await db.from("workspaces").select("system").eq("id", workspaceId).single()).data;
  const pub = (await db.from("architecture_versions").select("id, status").eq("workspace_id", workspaceId).eq("status", "published").maybeSingle()).data;
  const ver = pub ?? (mode === "sandbox" ? (await db.from("architecture_versions").select("id, status").eq("workspace_id", workspaceId).order("version_number", { ascending: false }).limit(1).maybeSingle()).data : null);
  if (!ver) throw new Error("لا توجد نسخة معتمدة للتشغيل");
  const scope = { workspace_id: workspaceId, system: ws?.system ?? null };
  const runId = crypto.randomUUID();
  const base = { versionId: ver.id, versionStatus: ver.status, draftBeforeCheck: null, issues: [], facts: [] as RunResult["facts"] };
  const done = (r: Omit<RunResult, "versionId" | "versionStatus" | "trace" | "totalMs" | "draftBeforeCheck" | "issues" | "facts"> & Partial<RunResult>): RunResult =>
    ({ ...base, ...r, trace, totalMs: Date.now() - t0 });

  try {
    const cls = await step("A02", "تحديد النية", async () => {
      const r = await ai(
        `صنّف رسالة العميل إلى نية واحدة فقط من: product_inquiry, purchase, order_status, complaint, shipping, greeting, other. استخرج اسم المنتج إن ذُكر صراحة فقط. أعد JSON فقط: {"intent":"...","confidence":0-1,"product":"..."|null}`,
        message, scope, `arch:${runId}:A02`);
      return parseIntent(extractJson(r.text));
    });
    const { intent, confidence, product } = cls!;
    const meta = { intent, intentLabel: INTENT_LABEL[intent], confidence };
    if (HUMAN_INTENTS.has(intent)) {
      trace.push({ code: "K11", label: "إحالة لموظف", status: "ok", ms: 0 });
      return done({ ...meta, outcome: "human", reply: "نأسف جدًا لما حدث. تم تحويل محادثتك لأحد أفراد فريقنا وسيتواصل معك حالًا." });
    }
    if (confidence < MIN_CONFIDENCE) return done({ ...meta, outcome: "clarify", reply: CLARIFY });

    const plan = planDataSteps({ hasCustomer: false, productQuery: !!product || intent === "product_inquiry" || intent === "purchase", productResolved: false, needsVariant: false });
    for (const p of plan.filter((x) => !x.run)) trace.push({ code: p.code, label: p.why, status: "skipped", ms: 0 });
    let items: RunResult["facts"] = [];
    if (plan.find((p) => p.code === "G07")?.run) {
      items = (await step("G07", "استخراج بيانات المنتجات", async () => {
        let q = db.from("catalog_items").select("id, name, price, item_variants(name, price, stock, status)").eq("workspace_id", workspaceId).eq("status", "active").limit(5);
        const term = (product ?? "").replace(/[%,()]/g, " ").trim();
        if (term) q = q.ilike("name", `%${term}%`);
        const r = await q; if (r.error) throw new Error(r.error.message);
        return (r.data ?? []).map((i: any) => ({ name: i.name, price: i.price, variants: (i.item_variants ?? []).filter((v: any) => v.status !== "archived").map((v: any) => ({ name: v.name, price: v.price, stock: v.stock })) }));
      })) ?? [];
      if (product && !items.length) {
        trace.push({ code: "H", label: "حزمة الحقائق", status: "warning", ms: 0, detail: "المنتج غير موجود في الكتالوج" });
        return done({ ...meta, outcome: "reply", reply: `للأسف مش لاقي "${product}" عندنا حاليًا. تحب أرشح لك منتجات متاحة؟` });
      }
    }
    const facts: FactPack = {
      prices: items.flatMap((i) => [i.price, ...i.variants.map((v) => v.price)]).filter((n): n is number => typeof n === "number"),
      numbers: [], phones: [], deliveryPromise: null,
    };
    const draft = await step("K17", "صياغة الرد النهائي", async () => (await ai(
      `أنت موظف خدمة عملاء لمتجر، تكتب بالعامية المصرية بإيجاز ولطف. اكتب الرد فقط. القاعدة الصارمة: لا تذكر أي سعر أو رقم أو مدة توصيل أو وعد غير موجود حرفيًا في "الحقائق". إن لم تتوفر معلومة فقل إنك ستتأكد منها. لا تخترع منتجات.`,
      `نية العميل: ${INTENT_LABEL[intent]}\nالحقائق (JSON): ${JSON.stringify(items)}\nرسالة العميل: ${message}`, scope, `arch:${runId}:K17`)).text);
    const s = Date.now(); const v = verifyClaims(draft!, facts);
    trace.push({ code: "H", label: "تدقيق الادعاءات", status: v.ok ? "ok" : "warning", ms: Date.now() - s, ...(v.ok ? {} : { detail: `${v.issues.length} ادعاء غير مُسند تم تصحيحه` }) });
    const g = canSendAutomatic("open");
    trace.push({ code: "U01", label: mode === "sandbox" ? "إرسال (محاكاة — لم يُرسل)" : "فحص ما قبل الإرسال", status: g.ok ? "ok" : "skipped", ms: 0 });
    return done({ ...meta, outcome: "reply", reply: v.text, draftBeforeCheck: v.ok ? null : draft, issues: v.issues, facts: items });
  } catch (e: any) {
    if (e?.blocker) return done({ intent: null, intentLabel: null, confidence: 0, outcome: "fallback", reply: FALLBACK });
    throw e;
  }
}

/** Run a sensitive action once per key; a repeat returns the stored result. */
export async function executeOnce<T extends Record<string, unknown>>(admin: any, a: { workspaceId: string; conversationId: string | null; actionType: string; key: string; mode: "live" | "sandbox" }, run: () => Promise<T>): Promise<{ result: T; reused: boolean }> {
  const prior = (await admin.from("architecture_action_executions").select("result").eq("workspace_id", a.workspaceId).eq("idempotency_key", a.key).maybeSingle()).data;
  if (prior) return { result: prior.result as T, reused: true };
  const result = await run();
  const ins = await admin.from("architecture_action_executions").insert({ workspace_id: a.workspaceId, conversation_id: a.conversationId, action_type: a.actionType, idempotency_key: a.key, mode: a.mode, result });
  if (ins.error?.code === "23505") {
    const again = (await admin.from("architecture_action_executions").select("result").eq("workspace_id", a.workspaceId).eq("idempotency_key", a.key).single()).data;
    return { result: again.result as T, reused: true };
  }
  return { result, reused: false };
}
