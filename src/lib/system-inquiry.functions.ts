// Store-owner support assistant: one server function per question. Reads the account as the signed-in user
// (RLS) and only ever writes to the assistant's own chat tables — never to the owner's account data.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { threadTitle } from "@/core/inquiry";

const sys = z.enum(["services", "ecommerce"]);

export const askSystemInquiry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    workspaceId: z.string().uuid(), system: sys, threadId: z.string().uuid().nullable(),
    text: z.string().max(4000), imagePath: z.string().max(300).nullable(),
  }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const text = data.text.trim();
    if (!text && !data.imagePath) throw new Error("اكتب سؤالك أو أرفق صورة");
    // Membership + system are checked through the user's own client (RLS), never assumed.
    const ws = (await db.from("workspaces").select("id, system").eq("id", data.workspaceId).maybeSingle()).data;
    if (!ws) throw new Error("لا تملك صلاحية الوصول لهذا الحساب");
    if (ws.system !== data.system) throw new Error("نظام الحساب غير مطابق");

    let imageUrl: string | null = null;
    if (data.imagePath) {
      if (!data.imagePath.startsWith(`${data.workspaceId}/inquiry/${data.system}/`) || data.imagePath.includes("..")) throw new Error("صورة من حساب آخر");
      const s = await db.storage.from("chat-media").createSignedUrl(data.imagePath, 600);
      if (s.error || !s.data) throw new Error("الصورة غير موجودة أو لا تملك صلاحية فتحها");
      imageUrl = s.data.signedUrl;
    }

    let threadId = data.threadId;
    let threadFocus: string | null = null;
    let focusId: string | null = null;
    if (threadId) {
      const t = (await db.from("system_inquiry_threads").select("id, focus_conversation_id").eq("id", threadId).eq("workspace_id", data.workspaceId).eq("system", data.system).maybeSingle()).data;
      if (!t) throw new Error("المحادثة غير موجودة");
      threadFocus = t.focus_conversation_id;
    } else {
      const t = await db.from("system_inquiry_threads").insert({ workspace_id: data.workspaceId, system: data.system, title: threadTitle(text, !!data.imagePath), created_by: context.userId }).select("id").single();
      if (t.error) throw new Error(t.error.message);
      threadId = t.data.id;
    }

    const prev = (await db.from("system_inquiry_messages").select("role, text").eq("thread_id", threadId).order("created_at", { ascending: true }).limit(40)).data ?? [];
    const own = await db.from("system_inquiry_messages").insert({ thread_id: threadId, workspace_id: data.workspaceId, system: data.system, role: "owner", text, image_url: data.imagePath }).select("id").single();
    if (own.error) throw new Error(own.error.message);

    const { buildInquiryContext, answerInquiry, readScreenshot } = await import("./system-inquiry.server");
    const { billedAiCall, InsufficientBalanceError } = await import("./billing.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    let reply: { text: string; diagnosis: unknown };
    try {
      const shot = imageUrl ? await readScreenshot(imageUrl) : null;
      const snapshot = await buildInquiryContext(db, data.workspaceId, data.system, text, { hints: shot?.hints ?? null, threadFocus });
      focusId = ((snapshot.focused as Record<string, { rows?: unknown }>)["focus_conversation_id"]?.rows as string | null) ?? null;
      const est = Math.ceil(JSON.stringify(snapshot).length / 3) + 4000;
      const r = await billedAiCall({ workspace_id: data.workspaceId, system: data.system },
        { operation: "ai_system_inquiry", key: `inquiry:${own.data.id}`, reference: threadId, estInputTokens: Math.min(est, 60_000), estOutputTokens: 3000 },
        () => answerInquiry({ sys: data.system, history: prev.map((m) => ({ role: m.role as "owner" | "assistant", text: m.text })), question: text, imageUrl, context: snapshot }),
        (x) => ({ ...x.usage, inputTokens: (x.usage.inputTokens ?? 0) + (shot?.usage.inputTokens ?? 0) || null, outputTokens: (x.usage.outputTokens ?? 0) + (shot?.usage.outputTokens ?? 0) || null }));
      reply = { text: r.markdown, diagnosis: r.diagnosis };
    } catch (e) {
      const msg = e instanceof InsufficientBalanceError ? "رصيد الذكاء الاصطناعي غير كافٍ للرد على استفسارك. اشحن المحفظة من صفحة «المحفظة» ثم أعد السؤال." : `تعذر الرد الآن: ${e instanceof Error ? e.message : String(e)}`;
      reply = { text: msg, diagnosis: null };
    }
    // Assistant answers are written server-side only (owners cannot forge them from the browser).
    const ins = await supabaseAdmin.from("system_inquiry_messages").insert({ thread_id: threadId, workspace_id: data.workspaceId, system: data.system, role: "assistant", text: reply.text, diagnosis: reply.diagnosis as never }).select("id").single();
    if (ins.error) throw new Error(ins.error.message);
    await db.from("system_inquiry_threads").update({ updated_at: new Date().toISOString(), ...(focusId ? { focus_conversation_id: focusId } : {}) }).eq("id", threadId);
    return { threadId };
  });
