// Guidance cards: save with conflict check (deterministic first, AI only adds warnings).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { canSave, detectConflicts, normalizeSituation, scopesOverlap, type GuidanceCard } from "@/core/guidance";
import { MAX_GUIDANCE_MEDIA, validGuidanceMedia } from "@/core/guidance/media";

const sys = z.enum(["services", "ecommerce"]);

const media = z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(1).max(300), mime: z.string().min(1).max(100) })).max(MAX_GUIDANCE_MEDIA).default([]);
const cardInput = z.object({
  id: z.string().uuid().optional(),
  workspaceId: z.string().uuid(), system: sys,
  title: z.string().trim().min(2, "اكتب عنوان البطاقة (الحالة التي تستدعي التصرف)").max(200),
  description: z.string().max(3000), item_ids: z.array(z.string().uuid()).max(50),
  dont_text: z.string().max(3000), status: z.enum(["active", "inactive"]).default("active"), resolve_text: z.string().max(2000).nullable(),
  acknowledgeWarnings: z.boolean().default(false), do_media: media, dont_media: media,
});

export const saveGuidanceCard = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(cardInput)
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    if (!data.description.trim() && !data.do_media.length) throw new Error("اكتب وصف البطاقة (ما يفعله الرد)");
    for (const a of [...data.do_media, ...data.dont_media]) {
      if (!validGuidanceMedia(a, data.workspaceId, data.system)) throw new Error("مرفق من مساحة عمل أو نظام آخر");
      const r = await db.storage.from("chat-media").createSignedUrl(a.path, 60);
      if (r.error || !r.data) throw new Error("المرفق غير موجود أو لا تملك صلاحية الوصول إليه");
    }
    const others = ((await db.from("guidance_cards").select("*").eq("workspace_id", data.workspaceId).eq("system", data.system).eq("status", "active")).data ?? []) as GuidanceCard[];
    const card: GuidanceCard = { id: data.id ?? "new", title: data.title, item_ids: data.item_ids, description: data.description.trim(), dont_text: data.dont_text.trim(), resolve_text: data.resolve_text?.trim() || null, do_media: data.do_media, dont_media: data.dont_media };
    const conflicts = data.status === "active" ? detectConflicts(card, others) : [];
    if (!canSave(conflicts)) return { saved: false as const, conflicts };
    const flagged = new Set(conflicts.map((c) => c.otherId));
    const overlap = data.status !== "active" ? [] : others.filter((o) => o.id !== card.id && !flagged.has(o.id) && scopesOverlap(card, o) && normalizeSituation(o.title) === normalizeSituation(card.title));
    try {
      const { reviewCardConflicts } = await import("@/core/ai/lovable.server");
      const { billedAiCall } = await import("./billing.server");
      const args = [{ do: card.description, dont: card.dont_text, resolve: card.resolve_text }, overlap.map((o) => ({ id: o.id, do: o.description, dont: o.dont_text, resolve: o.resolve_text }))] as const;
      const ai = overlap.length ? (await billedAiCall({ workspace_id: data.workspaceId, system: data.system },
        { operation: "ai_card_review", key: `cards:${crypto.randomUUID()}`, estInputTokens: Math.ceil(JSON.stringify(args).length / 2) + 1000, estOutputTokens: 1000 },
        () => reviewCardConflicts(...args), (r) => r.usage)).conflicts : [];
      for (const a of ai) conflicts.push({ level: "possible", otherId: a.id, reason: `تعارض محتمل في المعنى (مساعد الذكاء الاصطناعي): ${a.reason}` });
    } catch (e) { console.error("AI conflict review failed", e); }
    if (conflicts.length && !data.acknowledgeWarnings) return { saved: false as const, conflicts };
    const fields = { title: card.title, description: card.description, item_ids: data.item_ids, dont_text: card.dont_text, status: data.status, resolve_text: card.resolve_text, do_media: data.do_media, dont_media: data.dont_media };
    const r = data.id
      ? await db.from("guidance_cards").update(fields).eq("id", data.id).eq("workspace_id", data.workspaceId).eq("system", data.system).select("id")
      : await db.from("guidance_cards").insert({ ...fields, workspace_id: data.workspaceId, system: data.system }).select("id");
    if (r.error) throw new Error(r.error.code === "42501" ? "لا تملك صلاحية الحفظ" : r.error.message);
    const saved = r.data?.[0];
    if (!saved) throw new Error("لا تملك صلاحية الحفظ");
    return { saved: true as const, conflicts, id: saved.id as string };
  });

