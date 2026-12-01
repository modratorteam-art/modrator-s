import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { orderStateSchema } from "@/core/runtime/order";

const ws = z.object({ workspaceId: z.string().uuid() });

/** Loads the latest architecture version for the workspace; seeds the first draft when none exists. */
export const getArchitecture = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const ok = await db.rpc("is_workspace_member", { _ws: data.workspaceId, _user: context.userId });
    if (ok.error || !ok.data) throw new Error("ليست لديك صلاحية على هذه المساحة");
    let v = (await db.from("architecture_versions").select("*").eq("workspace_id", data.workspaceId).order("version_number", { ascending: false }).limit(1).maybeSingle()).data;
    if (!v) {
      const { seedArchitecture } = await import("./architecture.server");
      const id = await seedArchitecture(db, data.workspaceId, context.userId);
      v = (await db.from("architecture_versions").select("*").eq("id", id).single()).data;
    }
    const q = (t: string, cols = "*") => db.from(t).select(cols).eq("architecture_version_id", v.id).order("order_index");
    const [stages, paths, lines, nodes, fields, sources, conns] = await Promise.all([
      q("architecture_stages"), q("architecture_paths"), q("architecture_lines"), q("architecture_nodes"), q("architecture_data_fields"),
      db.from("architecture_data_sources").select("*").eq("architecture_version_id", v.id).order("source_code"), q("architecture_connections"),
    ]);
    const nodeIds = (nodes.data ?? []).map((n: any) => n.id);
    const [inputs, outputs, nds] = nodeIds.length ? await Promise.all([
      db.from("architecture_node_inputs").select("*").in("node_id", nodeIds).order("order_index"),
      db.from("architecture_node_outputs").select("*").in("node_id", nodeIds).order("order_index"),
      db.from("architecture_node_data_sources").select("*").in("node_id", nodeIds),
    ]) : [{ data: [] }, { data: [] }, { data: [] }];
    for (const r of [stages, paths, lines, nodes, fields, sources, conns]) if (r.error) throw new Error(r.error.message);
    return JSON.parse(JSON.stringify({ version: v, stages: stages.data, paths: paths.data, lines: lines.data, nodes: nodes.data, fields: fields.data,
      sources: sources.data, connections: conns.data, inputs: inputs.data ?? [], outputs: outputs.data ?? [], nodeSources: nds.data ?? [] })) as ArchitectureData;
  });

export type ArchRow = Record<string, any> & { id: string };
export type ArchitectureData = { version: ArchRow; stages: ArchRow[]; paths: ArchRow[]; lines: ArchRow[]; nodes: ArchRow[]; fields: ArchRow[]; sources: ArchRow[];
  connections: ArchRow[]; inputs: ArchRow[]; outputs: ArchRow[]; nodeSources: ArchRow[] };

const patch = z.object({ node_name: z.string().min(1).max(200).optional(), short_name: z.string().max(80).nullable().optional(), node_type: z.string().max(40).optional(),
  execution_type: z.enum(["AI", "Code", "Both", "Manual"]).optional(), philosophy: z.string().max(5000).nullable().optional(), description: z.string().max(5000).nullable().optional(),
  ai_objective: z.string().max(5000).nullable().optional(), ai_instructions: z.string().max(20000).nullable().optional(), status: z.string().max(20).optional(),
  x: z.number().finite().optional(), y: z.number().finite().optional() });

/** Saves pending edits. Any node changed elsewhere since it was loaded is reported as a conflict and nothing is written. */
export const saveArchitecture = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({
    versionId: z.string().uuid(), force: z.boolean().default(false),
    nodes: z.array(z.object({ id: z.string().uuid(), expectedUpdatedAt: z.string(), patch })).max(500),
    addedConnections: z.array(z.object({ source_node_id: z.string().uuid(), target_node_id: z.string().uuid(), connection_type: z.enum(["direct", "conditional"]), connection_label: z.string().max(200).nullable() })).max(500),
    removedConnections: z.array(z.string().uuid()).max(500),
  }))
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    const v = (await db.from("architecture_versions").select("id, is_locked").eq("id", data.versionId).eq("workspace_id", data.workspaceId).maybeSingle()).data;
    if (!v) throw new Error("النسخة غير موجودة");
    if (v.is_locked) throw new Error("هذه النسخة مقفلة ولا تقبل التعديل");
    const ids = data.nodes.map((n) => n.id);
    const current = ids.length ? ((await db.from("architecture_nodes").select("*").in("id", ids).eq("architecture_version_id", v.id)).data ?? []) : [];
    const byId = new Map<string, any>(current.map((r: any) => [r.id, r]));
    const conflicts = data.nodes.filter((n) => { const r = byId.get(n.id); return !r || new Date(r.updated_at).getTime() !== new Date(n.expectedUpdatedAt).getTime(); })
      .map((n) => ({ id: n.id, code: byId.get(n.id)?.node_code ?? n.id }));
    if (conflicts.length && !data.force) return { ok: false as const, conflicts };
    const logs: any[] = [];
    for (const n of data.nodes) {
      const old = byId.get(n.id); if (!old) continue;
      const { x, y, ...rest } = n.patch;
      const upd: Record<string, unknown> = { ...rest };
      if (x !== undefined || y !== undefined) upd["display_settings"] = { ...(old.display_settings ?? {}), ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}) };
      const r = await db.from("architecture_nodes").update(upd).eq("id", n.id);
      if (r.error) throw new Error(r.error.message);
      logs.push({ architecture_version_id: v.id, entity_type: "node", entity_id: n.id, operation: "update",
        old_value: Object.fromEntries(Object.keys(upd).map((k) => [k, old[k] ?? null])), new_value: upd, changed_by: context.userId });
    }
    if (data.removedConnections.length) {
      const old = (await db.from("architecture_connections").select("*").in("id", data.removedConnections).eq("architecture_version_id", v.id)).data ?? [];
      const r = await db.from("architecture_connections").delete().in("id", old.map((o: any) => o.id));
      if (r.error) throw new Error(r.error.message);
      for (const o of old) logs.push({ architecture_version_id: v.id, entity_type: "connection", entity_id: o.id, operation: "delete", old_value: o, changed_by: context.userId });
    }
    if (data.addedConnections.length) {
      const ins = await db.from("architecture_connections").insert(data.addedConnections.map((c) => ({ ...c, workspace_id: data.workspaceId, architecture_version_id: v.id }))).select("*");
      if (ins.error) throw new Error(ins.error.message);
      for (const o of ins.data) logs.push({ architecture_version_id: v.id, entity_type: "connection", entity_id: o.id, operation: "create", new_value: o, changed_by: context.userId });
    }
    if (logs.length) { const r = await db.from("architecture_change_logs").insert(logs); if (r.error) throw new Error(r.error.message); }
    return { ok: true as const, conflicts: [] as { id: string; code: string }[] };
  });

async function assertMember(db: any, ws: string, user: string) {
  const ok = await db.rpc("is_workspace_member", { _ws: ws, _user: user });
  if (ok.error || !ok.data) throw new Error("ليست لديك صلاحية على هذه المساحة");
}

/** Sandbox: runs the same runtime pipeline as live, without sending or writing orders. */
export const simulateMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({
    message: z.string().trim().min(1).max(2000),
    recentMessages: z.array(z.object({ direction: z.enum(["inbound", "outbound"]), body: z.string().trim().min(1).max(2000) })).max(10).default([]),
    orderState: orderStateSchema.optional(),
  }))
  .handler(async ({ data, context }) => {
    await assertMember(context.supabase, data.workspaceId, context.userId);
    const { runArchitecture } = await import("./runtime.server");
    try {
      return JSON.parse(JSON.stringify(await runArchitecture(context.supabase, data.workspaceId, data.message, "sandbox", { recentMessages: data.recentMessages, ...(data.orderState ? { orderState: data.orderState } : {}) }))) as import("./runtime.server").RunResult;
    } catch (e) {
      const { InsufficientBalanceError } = await import("./billing.server");
      if (e instanceof InsufficientBalanceError) throw new Error(e.message);
      throw e;
    }
  });

/** Publish gate: audits blocker nodes and links, then makes this version the only published one (previous → archived). */
export const publishArchitecture = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({ versionId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    await assertMember(db, data.workspaceId, context.userId);
    const v = (await db.from("architecture_versions").select("id, status").eq("id", data.versionId).eq("workspace_id", data.workspaceId).maybeSingle()).data;
    if (!v) throw new Error("النسخة غير موجودة");
    const nodes = (await db.from("architecture_nodes").select("id, node_code").eq("architecture_version_id", v.id)).data ?? [];
    const code = new Map<string, string>(nodes.map((n: any) => [n.id, n.node_code]));
    const conns = (await db.from("architecture_connections").select("source_node_id, target_node_id").eq("architecture_version_id", v.id)).data ?? [];
    const { auditForPublish, LIVE_STATUS } = await import("@/core/runtime/guards");
    const problems = auditForPublish(nodes.map((n: any) => ({ code: n.node_code })), conns.map((c: any) => ({ from: code.get(c.source_node_id) ?? "?", to: code.get(c.target_node_id) ?? "?" })));
    if (problems.length) return { ok: false as const, problems };
    const prev = await db.from("architecture_versions").update({ status: "archived" }).eq("workspace_id", data.workspaceId).eq("status", LIVE_STATUS).neq("id", v.id);
    if (prev.error) throw new Error(prev.error.message);
    const r = await db.from("architecture_versions").update({ status: LIVE_STATUS }).eq("id", v.id);
    if (r.error) throw new Error(r.error.message);
    await db.from("architecture_change_logs").insert({ architecture_version_id: v.id, entity_type: "version", entity_id: v.id, operation: "publish", new_value: { status: LIVE_STATUS }, changed_by: context.userId });
    return { ok: true as const, problems: [] as string[] };
  });

/** Stops automatic replies to real customers at once: the live version goes back to draft (sandbox keeps working). */
export const stopArchitecture = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({ versionId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    const db = context.supabase as any;
    await assertMember(db, data.workspaceId, context.userId);
    const { LIVE_STATUS } = await import("@/core/runtime/guards");
    const r = await db.from("architecture_versions").update({ status: "draft" }).eq("id", data.versionId).eq("workspace_id", data.workspaceId).eq("status", LIVE_STATUS).select("id");
    if (r.error) throw new Error(r.error.message);
    if (r.data?.length) await db.from("architecture_change_logs").insert({ architecture_version_id: data.versionId, entity_type: "version", entity_id: data.versionId, operation: "unpublish", new_value: { status: "draft" }, changed_by: context.userId });
    return { ok: true as const };
  });
