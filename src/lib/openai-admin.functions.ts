// Platform-admin server functions for the two OpenAI keys and operating models. Keys never leave the server.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const kind = z.enum(["admin", "usage"]);
async function requirePlatformAdmin(db: any) {
  const r = await db.rpc("is_platform_admin");
  if (r.error || !r.data) throw new Error("هذه الصفحة لمدير المنصة فقط");
}

export const getOpenAiSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { keyStatuses } = await import("./openai-keys.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const [keys, st, cron] = await Promise.all([
      keyStatuses(),
      context.supabase.from("billing_settings").select("openai_chat_model, openai_transcribe_model").eq("id", 1).single(),
      supabaseAdmin.rpc("pricing_cron_status"),
    ]);
    const { encKey } = await import("./openai-keys.server");
    return { keys, models: st.data ?? { openai_chat_model: null, openai_transcribe_model: null }, cron: (cron.data ?? null) as any, encReady: !!encKey() };
  });

export const saveOpenAiKeyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ kind, key: z.string().trim().min(20).max(400) }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const { validateKeyShape } = await import("@/core/billing/openai-keys");
    const bad = validateKeyShape(data.kind, data.key);
    if (bad) throw new Error(bad);
    const { saveOpenAiKey, runKeyTest } = await import("./openai-keys.server");
    await saveOpenAiKey(data.kind, data.key, context.userId);
    return runKeyTest(data.kind);
  });

export const testOpenAiKeyFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ kind }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const { runKeyTest } = await import("./openai-keys.server");
    return runKeyTest(data.kind);
  });

export const setOpenAiKeyEnabledFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ kind, enabled: z.boolean() }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const { setOpenAiKeyEnabled } = await import("./openai-keys.server");
    await setOpenAiKeyEnabled(data.kind, data.enabled);
    return { ok: true };
  });

export const saveOpenAiModelsFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    chat: z.string().trim().max(120).regex(/^[A-Za-z0-9._:-]*$/, "اسم نموذج غير صالح"),
    transcribe: z.string().trim().max(120).regex(/^[A-Za-z0-9._:-]*$/, "اسم نموذج غير صالح"),
  }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const { transcribeModelBillable } = await import("@/core/billing/openai-keys");
    if (data.transcribe && !transcribeModelBillable(data.transcribe)) throw new Error("نموذج التفريغ يجب أن يُحاسب بالتوكنز (مثل gpt-4o-mini-transcribe)؛ whisper يُحاسب بالمدة ولا يدخل نظام المحاسبة");
    const r = await context.supabase.from("billing_settings").update({ openai_chat_model: data.chat || null, openai_transcribe_model: data.transcribe || null, updated_by: context.userId, updated_at: new Date().toISOString() }).eq("id", 1).select("id");
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });
