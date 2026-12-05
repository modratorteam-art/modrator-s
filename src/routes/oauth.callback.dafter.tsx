import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { CircleCheck, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { exchangeOAuthAuthorizationCode } from "@/lib/oauth-provider.functions";

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export const Route = createFileRoute("/oauth/callback/dafter")({
  validateSearch: (search: Record<string, unknown>) => ({
    code: text(search["code"]),
    state: text(search["state"]),
    error: text(search["error"]),
  }),
  head: () => ({ meta: [{ title: "إكمال ربط Dafter — Modrator" }] }),
  component: DafterCallback,
});

function DafterCallback() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const ran = useRef(false);
  const [message, setMessage] = useState("جارٍ التحقق وإكمال الربط…");
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    let alive = true;
    void (async () => {
      if (search.error) {
        setFailed(true);
        setMessage(
          search.error === "access_denied"
            ? "تم إلغاء الموافقة في Dafter."
            : "لم تكتمل موافقة Dafter.",
        );
        return;
      }
      if (!search.code || !search.state) {
        setFailed(true);
        setMessage("رابط العودة غير مكتمل. ابدأ الربط مرة أخرى من صفحة التكاملات.");
        return;
      }
      const { data } = await supabase.auth.getUser();
      if (!data.user) {
        const returnTo = `${window.location.pathname}${window.location.search}`;
        navigate({ to: "/auth", search: { returnTo } as never, replace: true });
        return;
      }
      try {
        await exchangeOAuthAuthorizationCode({ data: { code: search.code, state: search.state } });
        if (!alive) return;
        setDone(true);
        setMessage("تم ربط حساب Dafter بنجاح. رُمّزت الرموز وحُفظت في الخادم.");
      } catch (error) {
        if (!alive) return;
        setFailed(true);
        setMessage(error instanceof Error ? error.message : "تعذر إكمال ربط Dafter");
      }
    })();
    return () => {
      alive = false;
    };
  }, [navigate, search.code, search.error, search.state]);

  return (
    <main dir="rtl" className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-md space-y-4 p-6 text-center">
        {done ? (
          <CircleCheck className="mx-auto size-10 text-emerald-600" />
        ) : failed ? null : (
          <Loader2 className="mx-auto size-9 animate-spin text-primary" />
        )}
        <h1 className="text-lg font-bold">
          {done ? "اكتمل الربط" : failed ? "لم يكتمل الربط" : "جارٍ إكمال الربط"}
        </h1>
        <p role={failed ? "alert" : "status"} className="text-sm text-muted-foreground">
          {message}
        </p>
        {(done || failed) && (
          <Button asChild className="w-full">
            <Link to="/app/integrations">العودة إلى التكاملات</Link>
          </Button>
        )}
      </Card>
    </main>
  );
}
