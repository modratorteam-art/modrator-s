// Facebook OAuth redirect target. Verifies the CSRF state, exchanges the code for a long-lived
// user token (stored encrypted on the state row), then sends the user back to Settings to pick a page.
// Every outcome is recorded in meta_admin_audit (no secrets) so the platform admin sees the exact reason.
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/meta/oauth/callback")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const u = new URL(request.url);
        const { normalizeOAuthState, judgeOAuthState, serverKeyKind } = await import("@/core/channels/meta");
        const raw = u.searchParams.get("state");
        const state = normalizeOAuthState(raw);
        const back = (q: Record<string, string>) => {
          const dest = new URL("/app/health", u.origin);
          for (const [k, v] of Object.entries(q)) dest.searchParams.set(k, v);
          return new Response(null, { status: 302, headers: { Location: dest.toString(), "Cache-Control": "no-store" } });
        };
        const base = { host: u.origin, statePrefix: state?.slice(0, 6) ?? null };
        // Best effort: diagnostics must never break the redirect.
        const note = async (action: string, actor: string | null, details: Record<string, unknown>) => {
          try {
            const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
            const { metaAudit } = await import("@/lib/meta.server");
            await metaAudit(supabaseAdmin, actor, action, { ...base, ...details });
          } catch (e) { console.error("meta oauth note failed", e instanceof Error ? e.message : e); }
        };
        const fail = async (reason: string, actor: string | null = null, extra: Record<string, unknown> = {}) => {
          console.error("meta oauth callback failed", reason, JSON.stringify({ ...base, ...extra }));
          await note("meta.oauth_failed", actor, { reason, ...extra });
          return back({ meta_error: reason });
        };

        if (!state) return fail("state_missing", null, { received: raw ? `${raw.length} chars` : "none" });

        let supabaseAdmin: Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
        try { ({ supabaseAdmin } = await import("@/integrations/supabase/client.server")); }
        catch (e) { return fail("state_lookup_failed", null, { error: e instanceof Error ? e.message : String(e) }); }

        const look = await supabaseAdmin.from("meta_oauth_states").select("*").eq("state", state).maybeSingle();
        if (look.error) return fail("state_lookup_failed", null, { error: look.error.message });
        const st = look.data;
        if (!st) {
          // An empty result with a non-service key means the database hid the row (RLS), not that it is missing.
          const kind = serverKeyKind(process.env['SUPABASE_SERVICE_ROLE_KEY']);
          return fail(kind === "service" ? "state_not_found" : "server_key_invalid", null, { serverKey: kind });
        }
        const verdict = judgeOAuthState(st, Date.now());
        const ageMin = Math.round((Date.now() - new Date(st.created_at).getTime()) / 60000);
        if (verdict.kind === "fail") return fail(verdict.reason, st.user_id, { ageMinutes: ageMin, startedOn: st.redirect_uri });
        if (verdict.kind === "resume") {
          await note("meta.oauth_returned", st.user_id, { repeat: true, ageMinutes: ageMin });
          return back({ meta_state: state });
        }

        if (u.searchParams.get("error")) {
          await supabaseAdmin.from("meta_oauth_states").update({ error: "تم إلغاء الموافقة على الصلاحيات من Facebook" }).eq("state", state);
          return fail("access_denied", st.user_id, { fbError: u.searchParams.get("error_reason") ?? u.searchParams.get("error") });
        }
        const code = u.searchParams.get("code");
        const { metaConfig, seal, graph, graphGet } = await import("@/lib/meta.server");
        const cfg = await metaConfig(supabaseAdmin);
        if (!cfg.encReady || !cfg.appId || !cfg.appSecret) return fail("not_configured", st.user_id);
        if (!code) return fail("exchange_failed", st.user_id, { error: "Facebook لم يرسل رمز التفويض" });
        const G = graph(cfg.version);
        try {
          const ex = await graphGet(`${G}/oauth/access_token?${new URLSearchParams({ client_id: cfg.appId, client_secret: cfg.appSecret, redirect_uri: st.redirect_uri, code })}`);
          if (!ex.ok || !ex.json?.access_token) throw new Error(ex.json?.error?.message ?? `HTTP ${ex.status}`);
          // Long-lived user token → page tokens derived from it do not expire.
          const ll = await graphGet(`${G}/oauth/access_token?${new URLSearchParams({ grant_type: "fb_exchange_token", client_id: cfg.appId, client_secret: cfg.appSecret, fb_exchange_token: ex.json.access_token })}`);
          const token = ll.ok && ll.json?.access_token ? ll.json.access_token : ex.json.access_token;
          const perms = await graphGet(`${G}/me/permissions`, token);
          const granted = ((perms.json?.data ?? []) as { permission: string; status: string }[]).filter((p) => p.status === "granted").map((p) => p.permission);
          const box = await seal(String(token));
          const up = await supabaseAdmin.from("meta_oauth_states").update({ user_token_ciphertext: box.ciphertext, user_token_iv: box.iv, granted_scopes: granted }).eq("state", state);
          if (up.error) throw new Error(`حفظ الرمز: ${up.error.message}`);
          await note("meta.oauth_returned", st.user_id, { ageMinutes: ageMin, granted });
          return back({ meta_state: state });
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          // Two simultaneous hits: the other one already stored the token, so this failure is harmless.
          const again = (await supabaseAdmin.from("meta_oauth_states").select("user_token_ciphertext, consumed_at").eq("state", state).maybeSingle()).data;
          if (again?.user_token_ciphertext && !again.consumed_at) return back({ meta_state: state });
          await supabaseAdmin.from("meta_oauth_states").update({ error: "تعذر استبدال رمز التفويض مع Meta" }).eq("state", state);
          return fail("exchange_failed", st.user_id, { error: msg, redirectUri: st.redirect_uri });
        }
      },
    },
  },
});
