import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const input = z.object({ workspaceId: z.string().uuid(), system: z.enum(["services", "ecommerce"]), runId: z.string().uuid().optional(), cardId: z.string().uuid().optional(), expectedVersion: z.number().int().positive().optional(), title: z.string().max(200).optional(), text: z.string().max(30000), media: z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(1).max(300), mime: z.string().min(1).max(100) })).max(10).default([]) });

export const processGuidanceCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth]).inputValidator(input)
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    if (!data.text.trim() && !data.media.length) throw new Error("اكتب محتوى البطاقة أو أضف صورة أو تسجيلًا صوتيًا");
    const { validGuidanceMedia } = await import("@/core/guidance/media");
    if (data.media.some((a) => !validGuidanceMedia(a, data.workspaceId, data.system))) throw new Error("مرفق غير صالح");
    const [role, ws, savedPrompts] = await Promise.all([
      db.rpc("has_workspace_role", { _ws: data.workspaceId, _user: context.userId, _roles: ["owner", "admin"] }),
      db.from("workspaces").select("system").eq("id", data.workspaceId).single(),
      db.from("card_processing_prompts").select("stage,prompt").eq("workspace_id", data.workspaceId).eq("system", data.system),
    ]);
    if (role.error || !role.data) throw new Error("إنشاء البطاقات متاح للمالك أو المدير فقط");
    if (ws.error || ws.data.system !== data.system) throw new Error("مساحة العمل غير صحيحة");
    if (savedPrompts.error) throw new Error(savedPrompts.error.message);
    const prompts = new Map(savedPrompts.data.map((r) => [r.stage, r.prompt]));
    const missing = [2, 3, 5, 7].filter((st) => !prompts.get(st)?.trim());
    if (missing.length) throw new Error(`أضف تعليمات المراحل ${missing.join("، ")} في صفحة معمارية معالجة بطاقات التوجيه أولًا`);
    const scope = { workspace_id: data.workspaceId, system: data.system };
    // Stage 1 records the source text and immutable run-version snapshot before any AI call.
    const title = data.title?.trim() || data.text.trim().slice(0, 80) || "بطاقة بمرفقات";
    // Images are described and voice notes transcribed so stage 2 reads them like the typed text.
    const { understand } = await import("./media.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { mediaText } = await import("@/core/media");
    const media = await understand(supabaseAdmin, data.media);
    const inputText = mediaText(data.text, media).replaceAll("من العميل", "من صاحب المتجر");
    if (!inputText.trim()) throw new Error("تعذر فهم المرفقات؛ اكتب محتوى البطاقة");
    let card;
    if (data.cardId) {
      const old = await db.from("guidance_cards").select("version").eq("id", data.cardId).eq("workspace_id", data.workspaceId).eq("system", data.system).single();
      if (old.error) throw new Error(old.error.message);
      if (data.expectedVersion && data.expectedVersion !== old.data.version) throw new Error("تم تعديل البطاقة؛ افتح نسختها الحالية وأعد المحاولة");
      card = await db.from("guidance_cards").update({ title, description: data.text, do_media: media as never }).eq("id", data.cardId).eq("workspace_id", data.workspaceId).eq("system", data.system).eq("version", old.data.version).select("*").single();
    } else {
      card = await db.from("guidance_cards").insert({ ...scope, title, description: data.text, do_media: media as never }).select("*").single();
    }
    if (card.error) throw new Error(card.error.message);
    const run = await db.from("card_processing_runs").insert({ ...scope, ...(data.runId ? { id: data.runId } : {}), card_id: card.data.id, card_version: card.data.version, input_text: inputText, stage: 1 }).select("*").single();
    if (run.error) throw new Error(run.error.message);
    const { runCardProcessing } = await import("./card-processing.server");
    return runCardProcessing(db, run.data, prompts);
  });