// Knowledge assistant + review center server functions. Every call re-checks owner/admin server-side.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const anyDb = (db: unknown) => db as { from: (t: string) => any; rpc: (f: string, a: Record<string, unknown>) => any };

export const createKnowledgeThread = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { scopeOf } = await import("./knowledge-assistant.server");
    const s = await scopeOf(context.supabase, context.userId, data.workspaceId);
    const r = await anyDb(context.supabase).from("knowledge_threads").insert({ workspace_id: s.workspaceId, system: s.system, title: "محادثة جديدة", origin: "owner" }).select("id").single();
    if (r.error) throw new Error(r.error.message);
    return { id: r.data.id as string };
  });

export const setKnowledgeThreadStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), threadId: z.string().uuid(), status: z.enum(["open", "resolved"]) }))
  .handler(async ({ data, context }) => {
    const { scopeOf } = await import("./knowledge-assistant.server");
    const s = await scopeOf(context.supabase, context.userId, data.workspaceId);
    const r = await anyDb(context.supabase).from("knowledge_threads").update({ status: data.status }).eq("id", data.threadId).eq("workspace_id", s.workspaceId).neq("origin", "review").select("id");
    if (r.error) throw new Error(r.error.message);
    if (!r.data?.length) throw new Error("المحادثة غير موجودة");
    return { ok: true };
  });

export const sendKnowledgeMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), threadId: z.string().uuid(), text: z.string().trim().max(4000), clientKey: z.string().min(8).max(80), attachments: z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(5).max(300), mime: z.string().max(100) })).max(6).default([]) }).refine((d) => d.text || d.attachments.length, "اكتب رسالتك أو أرفق ملف"))
  .handler(async ({ data, context }) => {
    const db = anyDb(context.supabase);
    const { scopeOf, runAssistantTurn } = await import("./knowledge-assistant.server");
    const s = await scopeOf(context.supabase, context.userId, data.workspaceId);
    if (data.attachments.some((a) => !a.path.startsWith(`${s.workspaceId}/knowledge/${data.threadId}/`))) throw new Error("مرفق غير صالح");
    // Everything slow (media understanding, AI turn, billing) runs after the response so the owner's send never waits.
    // The client shows the message instantly and polls; the same client key keeps retries idempotent.
    const work = async () => {
      // Images are described and voice is transcribed so the assistant reads them as the owner's words.
      const { understand } = await import("./media.server");
      const atts = data.attachments.length ? await understand(context.supabase as never, data.attachments) : [];
      const { ownerMediaText } = await import("@/core/media");
      const body = ownerMediaText(data.text, atts);
      const ins = await db.from("knowledge_messages").insert({ thread_id: data.threadId, workspace_id: s.workspaceId, role: "owner", body, meta: atts.length ? { attachments: atts, text: data.text } : {}, client_key: data.clientKey }).select("id").single();
      if (ins.error) {
        if (ins.error.code === "23505") return { status: "duplicate" as const };
        throw new Error(ins.error.code === "42501" ? "لا تملك صلاحية" : ins.error.message);
      }
      const t = await db.from("knowledge_threads").select("title").eq("id", data.threadId).single();
      if (t.data?.title === "محادثة جديدة") await db.from("knowledge_threads").update({ title: (data.text || body).slice(0, 60) }).eq("id", data.threadId);
      const { billedAiCall } = await import("./billing.server");
      const { knowledgeAssistantStep } = await import("@/core/ai/lovable.server");
      let out;
      try {
        out = await runAssistantTurn(context.supabase, s, data.threadId, body, async (input) => {
          const r = await billedAiCall({ workspace_id: s.workspaceId, system: s.system }, { operation: "ai_knowledge_assistant", key: `kassist:${data.clientKey}:${crypto.randomUUID()}`, reference: data.threadId, estInputTokens: Math.ceil(JSON.stringify(input).length / 2) + 1500, estOutputTokens: 800 }, () => knowledgeAssistantStep(input), (x) => x.usage);
          return r.step;
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await db.from("knowledge_messages").insert({ thread_id: data.threadId, workspace_id: s.workspaceId, role: "system", body: `تعذر الرد الآن: ${msg}`, client_key: `err:${data.clientKey}` });
        throw new Error(msg);
      }
      await db.from("knowledge_messages").insert({ thread_id: data.threadId, workspace_id: s.workspaceId, role: "assistant", body: out.message, meta: { proposals: out.proposalIds, ...out.meta }, client_key: `reply:${data.clientKey}` });
      return { status: "ok" as const, proposals: out.proposalIds.length };
    };
    const { getRequest } = await import("@tanstack/react-start/server");
    const { afterResponse } = await import("./background.server");
    const mode = await afterResponse(getRequest(), "knowledge.reply", work);
    return { status: mode === "deferred" ? ("queued" as const) : ("done" as const) };
  });

export const syncKnowledgeTopics = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { scopeOf, collectTopics, syncTopics } = await import("./knowledge-assistant.server");
    const s = await scopeOf(context.supabase, context.userId, data.workspaceId);
    // Held replies go through the automatic review first; only real store gaps become topics. Conflicts stay direct.
    const { reviewHeldDrafts, billedReviewStep } = await import("./knowledge-gap-review.server");
    const rev = await reviewHeldDrafts(context.supabase, s, billedReviewStep(s), 5).catch((e) => { console.error("held review failed", e instanceof Error ? e.message : e); return { reviewed: 0, owner: 0 }; });
    const conflicts = (await collectTopics(context.supabase, s.workspaceId, s.system)).filter((t) => t.origin_ref.startsWith("conflict:"));
    return { created: rev.owner + await syncTopics(context.supabase, s, conflicts), reviewed: rev.reviewed };
  });

export const approveKnowledgeProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), proposalId: z.string().uuid(), payload: z.record(z.string(), z.unknown()).nullable().optional() }))
  .handler(async ({ data, context }) => {
    const db = anyDb(context.supabase);
    const { scopeOf, loadIndexEntries } = await import("./knowledge-assistant.server");
    const { buildKnowledgeIndex, validateProposal } = await import("@/core/knowledge");
    const s = await scopeOf(context.supabase, context.userId, data.workspaceId);
    const p = (await db.from("knowledge_proposals").select("*").eq("id", data.proposalId).eq("workspace_id", s.workspaceId).maybeSingle()).data;
    if (!p) throw new Error("المقترح غير موجود");
    let payload: Record<string, unknown> | null = null;
    if (data.payload) {
      // Owner edits go through the same validation as AI proposals (allowed fields, account-type policy rules).
      const index = buildKnowledgeIndex(await loadIndexEntries(context.supabase, s.workspaceId, s.system));
      const v = validateProposal({ action_type: p.action_type, source_type: p.target_source_type, record_id: p.target_record_id, payload: data.payload, facts: [{ text: "عدّله صاحب المتجر", nature: "confirmed" }] }, index, s.system);
      if (!v.ok) throw new Error(v.error);
      payload = v.proposal.payload;
    }
    const r = await db.rpc("knowledge_apply_proposal", { _id: data.proposalId, _payload: payload });
    if (r.error) throw new Error(r.error.message);
    return r.data as { status: "approved" | "already_approved" | "conflict" };
  });

export const rejectKnowledgeProposal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), proposalId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { scopeOf } = await import("./knowledge-assistant.server");
    const s = await scopeOf(context.supabase, context.userId, data.workspaceId);
    const r = await anyDb(context.supabase).from("knowledge_proposals").update({ status: "rejected", decided_by: context.userId, decided_at: new Date().toISOString() }).eq("id", data.proposalId).eq("workspace_id", s.workspaceId).in("status", ["draft", "pending_approval", "conflict"]).select("id");
    if (r.error) throw new Error(r.error.message);
    if (!r.data?.length) throw new Error("تم التعامل مع هذا المقترح مسبقًا");
    return { ok: true };
  });

export const rollbackKnowledgeVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid(), versionId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { scopeOf } = await import("./knowledge-assistant.server");
    await scopeOf(context.supabase, context.userId, data.workspaceId);
    const r = await anyDb(context.supabase).rpc("knowledge_rollback", { _version: data.versionId });
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });
