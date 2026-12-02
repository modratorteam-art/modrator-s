/* eslint-disable @typescript-eslint/no-explicit-any */
export type AdminDb = any;

export async function getAdminDb(): Promise<AdminDb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

export async function ensureUserWorkspace(
  db: AdminDb,
  userId: string,
): Promise<{ id: string; owner_user_id: string }> {
  const membership = await db
    .from("workspace_members")
    .select("workspace_id, workspaces(id, owner_id, status)")
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if (membership.error) throw membership.error;
  const workspace = membership.data?.workspaces;
  if (workspace?.id) {
    return { id: workspace.id, owner_user_id: workspace.owner_id ?? userId };
  }
  const owned = await db
    .from("workspaces")
    .select("id, owner_id")
    .eq("owner_id", userId)
    .limit(1)
    .maybeSingle();
  if (owned.error) throw owned.error;
  if (owned.data?.id) {
    await db
      .from("workspace_members")
      .upsert(
        { workspace_id: owned.data.id, user_id: userId, role: "owner", status: "active" },
        { onConflict: "workspace_id,user_id" },
      );
    return { id: owned.data.id, owner_user_id: owned.data.owner_id ?? userId };
  }
  const inserted = await db
    .from("workspaces")
    .insert({ name: "مساحة OAuth", owner_id: userId })
    .select("id, owner_id")
    .single();
  if (inserted.error) throw inserted.error;
  const membershipInserted = await db
    .from("workspace_members")
    .insert({ workspace_id: inserted.data.id, user_id: userId, role: "owner", status: "active" });
  if (membershipInserted.error) throw membershipInserted.error;
  return { id: inserted.data.id, owner_user_id: inserted.data.owner_id };
}

export async function logOAuthAuditEvent(
  db: AdminDb,
  params: {
    workspaceId: string;
    ownerUserId: string;
    actorUserId?: string | null;
    appId: string;
    direction: "inbound" | "outbound";
    eventType: string;
    metadata?: Record<string, unknown>;
  },
): Promise<void> {
  const { error } = await db.from("oauth_audit_events").insert({
    workspace_id: params.workspaceId,
    owner_user_id: params.ownerUserId,
    actor_user_id: params.actorUserId ?? null,
    app_id: params.appId,
    direction: params.direction,
    event_type: params.eventType,
    metadata: params.metadata ?? {},
  });
  if (error) throw new Error("oauth_audit_write_failed");
}
