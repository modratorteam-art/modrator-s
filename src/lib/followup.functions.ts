// Automatic follow-up settings + safe move of old flows to guidance cards (owner/admin only, logged, undoable).
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database, Json } from "@/integrations/supabase/types";
import { parseDefinition } from "@/core/workflow";
import { buildFollowupFlow, cleanFollowup, previewFlow, settingsFromPreviews, type FollowupSettings } from "@/core/workflow/followup";

type DB = SupabaseClient<Database>;
type Sys = Database["public"]["Enums"]["business_system"];
const sys = z.enum(["services", "ecommerce"]);
const scopeIn = z.object({ workspaceId: z.string().uuid(), system: sys });
const must = <T,>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T; };

async function requireManager(db: DB, ws: string, userId: string) {
  const r = await db.rpc("has_workspace_role", { _ws: ws, _user: userId, _roles: ["owner", "admin"] });
  if (r.error || !r.data) throw new Error("هذه العملية متاحة للمالك والمدير فقط");
}
async function audit(ws: string, system: Sys, actor: string, action: string, details: Record<string, unknown>) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const r = await supabaseAdmin.from("audit_logs").insert({ workspace_id: ws, system, actor_id: actor, action, target: "flows", details: details as Json });
  if (r.error) console.error("audit log failed", r.error.message);
}

/** Saves settings and keeps the single hidden flow in sync (new version each change; archived when disabled). */
async function applySettings(db: DB, ws: string, system: Sys, userId: string, s: FollowupSettings) {
  const upd = must(await db.from("system_settings").update({ followup_settings: s as unknown as Json }).eq("workspace_id", ws).eq("system", system).select("id"));
  if (!upd.length) must(await db.from("system_settings").insert({ workspace_id: ws, system, followup_settings: s as unknown as Json }).select("id"));
  let flow: { id: string; status: string } | null = (await db.from("flows").select("id, status").eq("workspace_id", ws).eq("system", system).eq("managed", true).maybeSingle()).data;
  if (!s.enabled) {
    if (flow && flow.status === "active") must(await db.from("flows").update({ status: "archived" }).eq("id", flow.id).select("id"));
    return;
  }
  if (!flow) flow = must(await db.from("flows").insert({ workspace_id: ws, system, name: "المتابعة التلقائية", description: "يُدار تلقائيًا من إعدادات بطاقات التوجيه", managed: true, status: "draft" }).select("id, status").single());
  const last = must(await db.from("flow_versions").select("version").eq("flow_id", flow.id).order("version", { ascending: false }).limit(1));
  const ver: { id: string } = must<{ id: string }>(await db.from("flow_versions").insert({ workspace_id: ws, system, flow_id: flow.id, version: (last[0]?.version ?? 0) + 1, definition: buildFollowupFlow(s) as unknown as Json, created_by: userId }).select("id").single());
  must(await db.from("flows").update({ current_version_id: ver.id, status: "active" }).eq("id", flow.id).select("id"));
}

export const saveFollowup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn.extend({ settings: z.record(z.unknown()) }))
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const s = cleanFollowup(data.settings);
    await applySettings(context.supabase, data.workspaceId, data.system, context.userId, s);
    await audit(data.workspaceId, data.system, context.userId, "followup_settings_saved", { settings: s });
    return s;
  });

async function oldFlows(db: DB, ws: string, system: Sys) {
  const flows = must(await db.from("flows").select("id, name, current_version_id").eq("workspace_id", ws).eq("system", system).eq("status", "active").eq("managed", false));
  const ids = flows.map((f) => f.current_version_id).filter((x): x is string => !!x);
  const vers = ids.length ? must(await db.from("flow_versions").select("id, definition").in("id", ids)) : [];
  return flows.map((f) => {
    const v = vers.find((x) => x.id === f.current_version_id);
    let def = null; try { def = v ? parseDefinition(v.definition) : null; } catch { def = null; }
    return previewFlow(f, def);
  });
}

export const previewMigration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const flows = await oldFlows(context.supabase, data.workspaceId, data.system);
    const cur = (await context.supabase.from("system_settings").select("followup_settings").eq("workspace_id", data.workspaceId).eq("system", data.system).maybeSingle()).data;
    const migrated = must(await context.supabase.from("flows").select("id").eq("workspace_id", data.workspaceId).eq("system", data.system).not("migrated_at", "is", null));
    return { flows, settings: settingsFromPreviews(flows, cleanFollowup(cur?.followup_settings)), canUndo: migrated.length > 0 };
  });

export const runMigration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    await requireManager(db, data.workspaceId, context.userId);
    const flows = await oldFlows(db, data.workspaceId, data.system);
    if (!flows.length) return { moved: 0 }; // already moved → no duplicates
    const cur = (await db.from("system_settings").select("followup_settings").eq("workspace_id", data.workspaceId).eq("system", data.system).maybeSingle()).data;
    const s = settingsFromPreviews(flows, cleanFollowup(cur?.followup_settings));
    await applySettings(db, data.workspaceId, data.system, context.userId, s);
    // Archive only (never delete). Running conversations keep their pinned version and finish on it.
    must(await db.from("flows").update({ status: "archived", migrated_at: new Date().toISOString() }).in("id", flows.map((f) => f.flowId)).eq("workspace_id", data.workspaceId).select("id"));
    await audit(data.workspaceId, data.system, context.userId, "flows_migrated", { flows: flows.map((f) => ({ id: f.flowId, name: f.name })), settings: s });
    return { moved: flows.length };
  });

export const undoMigration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    await requireManager(db, data.workspaceId, context.userId);
    const back = must(await db.from("flows").update({ status: "active", migrated_at: null }).eq("workspace_id", data.workspaceId).eq("system", data.system).not("migrated_at", "is", null).select("id"));
    must(await db.from("flows").update({ status: "archived" }).eq("workspace_id", data.workspaceId).eq("system", data.system).eq("managed", true).select("id"));
    const cur = (await db.from("system_settings").select("followup_settings").eq("workspace_id", data.workspaceId).eq("system", data.system).maybeSingle()).data;
    must(await db.from("system_settings").update({ followup_settings: { ...cleanFollowup(cur?.followup_settings), enabled: false } as unknown as Json }).eq("workspace_id", data.workspaceId).eq("system", data.system).select("id"));
    await audit(data.workspaceId, data.system, context.userId, "flows_migration_undone", { restored: back.map((f) => f.id) });
    return { restored: back.length };
  });
