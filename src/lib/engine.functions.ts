// Server functions for the engines. Every call is authenticated; RLS scopes all data to the caller's workspaces.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const processConversationEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    conversationId: z.string().uuid(),
    eventType: z.enum(["customer_message", "test_message", "resume"]),
    text: z.string().max(4000).optional(),
    messageId: z.string().uuid().optional(),
    dedupeKey: z.string().min(1).max(200),
  }))
  .handler(async ({ data, context }) => {
    const { processEvent } = await import("./engine.server");
    const { lovableIntentProvider } = await import("@/core/ai/lovable.server");
    return JSON.parse(JSON.stringify(await processEvent(context.supabase, context.userId, data, lovableIntentProvider)));
  });

export const submitManualReply = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    conversationId: z.string().uuid(), body: z.string().max(4000), reason: z.string().max(500).nullable(),
    attachments: z.array(z.object({ kind: z.enum(["image", "audio"]), path: z.string().min(1).max(300), mime: z.string().min(1).max(100) })).max(4).default([]),
  }).refine((v) => v.body.trim().length > 0 || v.attachments.length > 0, "الرد فارغ"))
  .handler(async ({ data, context }) => {
    if (data.attachments.length) {
      const c = (await context.supabase.from("conversations").select("workspace_id").eq("id", data.conversationId).maybeSingle()).data;
      if (!c) throw new Error("المحادثة غير موجودة");
      const prefix = `${c.workspace_id}/${data.conversationId}/`;
      if (data.attachments.some((a) => !a.path.startsWith(prefix) || a.path.includes(".."))) throw new Error("مرفق غير صالح");
    }
    const { manualReply } = await import("./engine.server");
    return manualReply(context.supabase, context.userId, { ...data, body: data.body.trim() });
  });

export const resumeAutomation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ conversationId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const { resumeAuto } = await import("./engine.server");
    return resumeAuto(context.supabase, context.userId, data.conversationId);
  });

export const saveFlowVersion = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ flowId: z.string().uuid(), definition: z.any() }))
  .handler(async ({ data, context }) => {
    const { parseDefinition, validateDefinition } = await import("@/core/workflow");
    const def = parseDefinition(data.definition);
    if (!def) throw new Error("تعريف غير صالح");
    const db = context.supabase;
    const flow = (await db.from("flows").select("id, workspace_id, system").eq("id", data.flowId).maybeSingle()).data;
    if (!flow) throw new Error("المسار غير موجود");
    // goto_flow targets must be in the same workspace and system
    const targets = def.nodes.filter((n) => n.type === "goto_flow" && n.target_flow_id).map((n) => n.target_flow_id!);
    if (targets.length) {
      const ok = (await db.from("flows").select("id").in("id", targets).eq("workspace_id", flow.workspace_id).eq("system", flow.system)).data ?? [];
      if (ok.length !== new Set(targets).size) throw new Error("مسار هدف من نظام أو مساحة عمل أخرى");
    }
    const last = (await db.from("flow_versions").select("version").eq("flow_id", flow.id).order("version", { ascending: false }).limit(1)).data?.[0];
    const ins = await db.from("flow_versions").insert({ workspace_id: flow.workspace_id, system: flow.system, flow_id: flow.id, version: (last?.version ?? 0) + 1, definition: def as never, created_by: context.userId }).select("id, version").single();
    if (ins.error) throw new Error(ins.error.message);
    const up = await db.from("flows").update({ current_version_id: ins.data.id }).eq("id", flow.id);
    if (up.error) throw new Error(up.error.message);
    return { version: ins.data.version, errors: validateDefinition(def) };
  });

export const setFlowActive = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ flowId: z.string().uuid(), active: z.boolean() }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const flow = (await db.from("flows").select("id, current_version_id").eq("id", data.flowId).maybeSingle()).data;
    if (!flow) throw new Error("المسار غير موجود");
    if (data.active) {
      if (!flow.current_version_id) throw new Error("احفظ نسخة من المسار أولًا");
      const { parseDefinition, validateDefinition } = await import("@/core/workflow");
      const ver = (await db.from("flow_versions").select("definition").eq("id", flow.current_version_id).single()).data;
      const def = parseDefinition(ver?.definition);
      const errs = def ? validateDefinition(def) : ["تعريف تالف"];
      if (errs.length) throw new Error(`لا يمكن التفعيل: ${errs.join("، ")}`);
    }
    const r = await db.from("flows").update({ status: data.active ? "active" : "draft" }).eq("id", flow.id);
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });

export const reviewIntentEvaluation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ evaluationId: z.string().uuid(), correctedIntent: z.string().min(1).max(60), note: z.string().max(500).nullable() }))
  .handler(async ({ data, context }) => {
    const { reviewIntent } = await import("./engine.server");
    return reviewIntent(context.supabase, context.userId, data);
  });

export const runWorkflowTimeouts = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { runDueTimeouts } = await import("./engine.server");
    const { lovableIntentProvider } = await import("@/core/ai/lovable.server");
    return runDueTimeouts(context.supabase, context.userId, lovableIntentProvider);
  });

/** Copy a flow (and its current version) as a new draft in the same workspace + system. */
export const duplicateFlow = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ flowId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const f = (await db.from("flows").select("*").eq("id", data.flowId).maybeSingle()).data;
    if (!f) throw new Error("المسار غير موجود");
    const ins = await db.from("flows").insert({ workspace_id: f.workspace_id, system: f.system, name: `${f.name} (نسخة)`, description: f.description, item_id: f.item_id, status: "draft" }).select("id").single();
    if (ins.error) throw new Error(ins.error.message);
    if (f.current_version_id) {
      const v = (await db.from("flow_versions").select("definition").eq("id", f.current_version_id).single()).data;
      const nv = await db.from("flow_versions").insert({ workspace_id: f.workspace_id, system: f.system, flow_id: ins.data.id, version: 1, definition: v?.definition ?? {}, created_by: context.userId }).select("id").single();
      if (nv.error) throw new Error(nv.error.message);
      const up = await db.from("flows").update({ current_version_id: nv.data.id }).eq("id", ins.data.id);
      if (up.error) throw new Error(up.error.message);
    }
    return { id: ins.data.id };
  });
