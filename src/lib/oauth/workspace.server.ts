/* eslint-disable @typescript-eslint/no-explicit-any */
export type AdminDb = any;

export async function getAdminDb(): Promise<AdminDb> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin as any;
}

export async function ensureUserWorkspace(
  db: AdminDb,
  userId: string,
): Promise<{ id: string; owner_id: string }> {
  const profile = await db
    .from("profiles")
    .select("active_workspace_id")
    .eq("id", userId)
    .maybeSingle();
  if (profile.error) throw profile.error;

  if (profile.data?.active_workspace_id) {
    const active = await db
      .from("workspaces")
      .select("id, owner_id")
      .eq("id", profile.data.active_workspace_id)
      .eq("owner_id", userId)
      .maybeSingle();
    if (active.error) throw active.error;
    if (active.data) return active.data;
  }

  const existing = await db
    .from("workspaces")
    .select("id, owner_id")
    .eq("owner_id", userId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (existing.error) throw existing.error;
  if (existing.data) return existing.data;

  const inserted = await db
    .from("workspaces")
    .insert({ owner_id: userId })
    .select("id, owner_id")
    .single();
  if (inserted.error) throw inserted.error;
  return inserted.data;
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
  try {
    await db.from("oauth_audit_events").insert({
      workspace_id: params.workspaceId,
      owner_id: params.ownerUserId,
      actor_user_id: params.actorUserId ?? null,
      app_id: params.appId,
      direction: params.direction,
      event_type: params.eventType,
      metadata: params.metadata ?? {},
    });
  } catch {
    // Never fail an OAuth transaction due to audit write failure
  }
}
