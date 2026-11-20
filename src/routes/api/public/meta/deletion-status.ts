import { createFileRoute } from "@tanstack/react-router";

// Public status page Meta shows the user. Reveals only status + date for a non-guessable code — no personal data.
export const Route = createFileRoute("/api/public/meta/deletion-status")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const code = new URL(request.url).searchParams.get("code") ?? "";
        if (!/^MD-[0-9A-F]{24}$/.test(code)) return new Response("invalid code", { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const r = (await (supabaseAdmin as any).from("meta_data_requests").select("status, created_at, completed_at").eq("confirmation_code", code).eq("kind", "deletion").maybeSingle()).data;
        const body = r
          ? `<p>رمز التأكيد: <b>${code}</b></p><p>الحالة: ${r.status === "completed" ? "تم حذف بيانات التفويض" : "قيد التنفيذ"}</p><p>التاريخ: ${new Date(r.completed_at ?? r.created_at).toISOString().slice(0, 10)}</p>`
          : `<p>لم يتم العثور على طلب بهذا الرمز.</p>`;
        return new Response(`<!doctype html><html dir="rtl" lang="ar"><meta charset="utf-8"><title>حالة طلب حذف البيانات — Modrator</title><body style="font-family:system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem">${body}</body></html>`, { status: r ? 200 : 404, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
      },
    },
  },
});
