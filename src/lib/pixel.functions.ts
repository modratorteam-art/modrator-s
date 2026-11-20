// Authenticated server functions for the store's Meta pixel (Conversions API). The token is never returned.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const wsIn = z.object({ workspaceId: z.string().uuid() });

async function requireRole(db: any, ws: string, userId: string, admin: boolean) {
  const r = admin
    ? await db.rpc("has_workspace_role", { _ws: ws, _user: userId, _roles: ["owner", "admin"] })
    : await db.rpc("is_workspace_member", { _ws: ws, _user: userId });
  if (r.error || !r.data) throw new Error(admin ? "هذا الإجراء متاح لمالك المساحة أو المدير فقط" : "لا تملك صلاحية الوصول");
}

export const getPixelSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsIn)
  .handler(async ({ data, context }) => {
    await requireRole(context.supabase, data.workspaceId, context.userId, false);
    const db = context.supabase;
    const s = (await db.from("meta_pixel_settings").select("pixel_id, token_last4, test_event_code, enabled, updated_at").eq("workspace_id", data.workspaceId).maybeSingle()).data;
    const events = (await db.from("meta_pixel_events").select("id, kind, status, last_error, occurred_at, sent_at, orders(reference)")
      .eq("workspace_id", data.workspaceId).order("created_at", { ascending: false }).limit(15)).data ?? [];
    return {
      pixelId: s?.pixel_id ?? "", tokenLast4: s?.token_last4 ?? null, testEventCode: s?.test_event_code ?? "", enabled: !!s?.enabled,
      events: events.map((e: any) => ({ id: e.id as string, kind: e.kind as string, status: e.status as string, error: e.last_error as string | null, at: e.occurred_at as string, reference: (e.orders?.reference ?? null) as string | null })),
    };
  });

export const savePixelSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsIn.extend({
    pixelId: z.string().trim().regex(/^\d{5,25}$/, "رقم البيكسل أرقام فقط"),
    token: z.string().trim().max(1000).optional(),
    testEventCode: z.string().trim().max(60).optional(),
    enabled: z.boolean(),
  }))
  .handler(async ({ data, context }) => {
    await requireRole(context.supabase, data.workspaceId, context.userId, true);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { pixelToken, verifyPixel } = await import("./pixel.server");
    const { vaultSeal } = await import("./vault.server");
    const { last4 } = await import("@/core/pixel/events");
    const cur = (await supabaseAdmin.from("meta_pixel_settings").select("token_ciphertext, token_iv").eq("workspace_id", data.workspaceId).maybeSingle()).data;
    const token = data.token || (cur ? await pixelToken(cur) : null);
    if (!token) throw new Error("اكتب مفتاح Conversions API");
    const bad = await verifyPixel(supabaseAdmin, data.pixelId, token);
    if (bad) throw new Error(`ميتا رفضت رقم البيكسل أو المفتاح: ${bad}`);
    const box = data.token ? await vaultSeal(data.token) : null;
    const r = await supabaseAdmin.from("meta_pixel_settings").upsert({
      workspace_id: data.workspaceId, pixel_id: data.pixelId, test_event_code: data.testEventCode || null, enabled: data.enabled, updated_by: context.userId,
      ...(box ? { token_ciphertext: box.ciphertext, token_iv: box.iv, token_last4: last4(data.token!) } : {}),
    }, { onConflict: "workspace_id" });
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });

/** Sends this workspace's waiting events now (also runs on the scheduler). */
export const flushPixelEvents = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsIn)
  .handler(async ({ data, context }) => {
    await requireRole(context.supabase, data.workspaceId, context.userId, true);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { dispatchPixelEvents } = await import("./pixel.server");
    return dispatchPixelEvents(supabaseAdmin, { workspaceId: data.workspaceId, limit: 50 });
  });
