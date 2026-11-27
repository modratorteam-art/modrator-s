// Store API server helpers: archive rows and outbound delivery to the connected system (signed, logged).
import { signBody, type ApiEvent } from "@/core/api";

type DB = any;

export async function logApi(db: DB, row: { workspace_id: string; direction: "inbound" | "outbound"; method: string; target: string; status_code: number | null; ok: boolean; request?: unknown; response?: unknown; error?: string | null }) {
  const r = await db.from("api_logs").insert({ ...row, request: row.request ?? null, response: row.response ?? null, error: row.error?.slice(0, 500) ?? null });
  if (r.error) console.error("api log failed", r.error.message);
}

async function openBox(c: string | null, iv: string | null): Promise<string | null> {
  if (!c || !iv) return null;
  const { vaultOpen } = await import("./vault.server");
  return (await vaultOpen({ ciphertext: c, iv }, [])).plain;
}

export async function signingSecret(s: { signing_ciphertext: string | null; signing_iv: string | null }) { return openBox(s.signing_ciphertext, s.signing_iv); }

/** Sends one event to the connected system. `force` ignores the on/off + event filter (test / retry). */
export async function sendExternal(db: DB, workspaceId: string, event: ApiEvent | "test", data: unknown, opts: { force?: boolean } = {}) {
  const s = (await db.from("api_settings").select("*").eq("workspace_id", workspaceId).maybeSingle()).data;
  if (!s?.external_url) return { ok: false, skipped: true, error: "لا يوجد نظام خارجي مربوط" };
  if (!opts.force && (!s.external_enabled || !(s.external_events ?? []).includes(event))) return { ok: false, skipped: true };
  const body = JSON.stringify({ event, workspace_id: workspaceId, sent_at: new Date().toISOString(), data });
  const ts = String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = { "content-type": "application/json", "x-event": event, "x-timestamp": ts };
  const token = await openBox(s.external_token_ciphertext, s.external_token_iv);
  if (token) headers["authorization"] = `Bearer ${token}`;
  const secret = await signingSecret(s);
  if (secret) headers["x-signature"] = await signBody(secret, ts, body);
  let status: number | null = null, resp: unknown = null, error: string | null = null;
  try {
    const r = await fetch(s.external_url, { method: "POST", headers, body, signal: AbortSignal.timeout(10000) });
    status = r.status;
    const t = (await r.text()).slice(0, 2000);
    try { resp = JSON.parse(t); } catch { resp = t; }
    if (!r.ok) error = `رد النظام الخارجي ${r.status}`;
  } catch (e) { error = e instanceof Error ? e.message : String(e); }
  const ok = !error;
  await logApi(db, { workspace_id: workspaceId, direction: "outbound", method: "POST", target: event, status_code: status, ok, request: JSON.parse(body), response: resp, error });
  return { ok, status, error };
}

/** Best-effort notification after an order is saved; never throws. */
export async function notifyExternal(db: DB, workspaceId: string, event: ApiEvent, data: unknown) {
  try { await sendExternal(db, workspaceId, event, data); } catch (e) { console.error("external notify failed", e instanceof Error ? e.message : e); }
}
