import type { SupabaseClient } from "@supabase/supabase-js";
import { AUDIT_LIMIT, INBOUND_FIELDS, OUTBOX_FIELDS, canRetry } from "@/core/integrations/dafter/audit";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = SupabaseClient<any>;

/** Owners/admins only; checked with the caller's own session, never trusted from the browser. */
export async function assertWorkspaceAdmin(userDb: Db, workspaceId: string, userId: string) {
  const { data, error } = await userDb.rpc("has_workspace_role", { _ws: workspaceId, _user: userId, _roles: ["owner", "admin"] });
  if (error || !data) throw new Error("لا تملك صلاحية إدارة تكامل دافتر في مساحة العمل هذه");
}

export async function listOutbox(admin: Db, workspaceId: string) {
  const { data, error } = await admin.from("dafter_outbox_events").select(OUTBOX_FIELDS)
    .eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(AUDIT_LIMIT);
  if (error) throw new Error("تعذر قراءة أحداث الصادر");
  return data ?? [];
}

export async function listInbound(admin: Db, workspaceId: string) {
  const { data, error } = await admin.from("dafter_inbound_events").select(INBOUND_FIELDS)
    .eq("workspace_id", workspaceId).order("received_at", { ascending: false }).limit(AUDIT_LIMIT);
  if (error) throw new Error("تعذر قراءة سجل الوارد");
  return data ?? [];
}

export async function retryOutboxEvent(admin: Db, workspaceId: string, eventId: string, now = new Date()) {
  const { data: ev } = await admin.from("dafter_outbox_events").select("id,status,next_attempt_at,last_error")
    .eq("id", eventId).eq("workspace_id", workspaceId).maybeSingle();
  if (!ev) throw new Error("الحدث غير موجود في مساحة العمل هذه");
  if (!canRetry(ev, now.getTime())) throw new Error("هذا الحدث ليس فاشلًا أو معزولًا");
  const { data, error } = await admin.rpc("retry_dafter_outbox_events", { p_workspace_id: workspaceId, p_event_id: eventId });
  if (error || data !== 1) throw new Error("تعذر إعادة الحدث إلى طابور الإرسال");
  return { id: eventId };
}

export async function retryAllPendingDafterEvents(admin: Db, workspaceId: string) {
  const { data, error } = await admin.rpc("retry_dafter_outbox_events", { p_workspace_id: workspaceId, p_event_id: null });
  if (error || typeof data !== "number") throw new Error("تعذر إعادة الأحداث إلى طابور الإرسال");
  return data;
}
