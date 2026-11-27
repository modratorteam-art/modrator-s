import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const input = z.object({ workspaceId: z.string().uuid(), system: z.enum(["services", "ecommerce"]), runId: z.string().uuid().optional(), originEntryId: z.string().uuid().optional(), title: z.string().max(200).optional(), text: z.string().max(30000), media: z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(1).max(300), mime: z.string().min(1).max(100) })).max(10).default([]) });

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
    const missing = [2, 3, 5].filter((st) => !prompts.get(st)?.trim());
    if (missing.length) throw new Error(`أضف تعليمات المراحل ${missing.join("، ")} في صفحة معمارية معالجة بطاقات التوجيه أولًا`);
    const scope = { workspace_id: data.workspaceId, system: data.system };
    if (data.originEntryId) {
      const origin = await db.from("merge_info_entries").select("id").eq("id", data.originEntryId).eq("workspace_id", data.workspaceId).eq("system", data.system).maybeSingle();
      if (origin.error) throw new Error(origin.error.message);
      if (!origin.data) throw new Error("المعلومة المطلوب إعادة معالجتها غير موجودة");
    }
    // Stage 1 records the source text and attachments directly before any AI call.
    // Media are raw execution attachments: never described or transcribed; only the owner's typed text is understood.
    const media = data.media;
    const inputText = data.text.trim();
    if (!inputText) throw new Error("اكتب نص التوجيه؛ الصور والتسجيلات تُرسل مع الرد كما هي ولا تُقرأ");
    const run = await db.from("card_processing_runs").insert({ ...scope, ...(data.runId ? { id: data.runId } : {}), input_text: inputText, input_media: media, stage: 1 }).select("*").single();
    if (run.error) throw new Error(run.error.message);
    const { runCardProcessing } = await import("./card-processing.server");
    return runCardProcessing(db, run.data, prompts, data.originEntryId ? { originEntryId: data.originEntryId } : {});
  });