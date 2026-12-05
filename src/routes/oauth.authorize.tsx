import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { BRAND } from "@/lib/brand";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LoadingState } from "@/components/app/states";
import {
  getOAuthAuthorizationRequest,
  approveOAuthAuthorization,
  denyOAuthAuthorization,
} from "@/lib/oauth-provider.functions";

function searchString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export const Route = createFileRoute("/oauth/authorize")({
  validateSearch: (search: Record<string, unknown>) => ({
    client_id: searchString(search["client_id"]),
    redirect_uri: searchString(search["redirect_uri"]),
    response_type: searchString(search["response_type"]),
    scope: searchString(search["scope"]),
    state: searchString(search["state"]),
    code_challenge: searchString(search["code_challenge"]),
    code_challenge_method: searchString(search["code_challenge_method"]),
  }),
  head: () => ({ meta: [{ title: "موافقة الربط — Modrator" }] }),
  component: OAuthAuthorizePage,
});

function OAuthAuthorizePage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const [auth, setAuth] = useState<{ checked: boolean; email: string | null }>({
    checked: false,
    email: null,
  });
  const [busy, setBusy] = useState(false);
  const request = useMemo(
    () => ({
      clientId: search.client_id,
      redirectUri: search.redirect_uri,
      responseType: search.response_type as "code",
      scope: search.scope,
      state: search.state,
      codeChallenge: search.code_challenge,
      codeChallengeMethod: search.code_challenge_method as "S256",
    }),
    [search],
  );
  const details = useQuery({
    queryKey: [
      "oauth-authorization",
      search.client_id,
      search.redirect_uri,
      search.scope,
      search.state,
      search.code_challenge,
    ],
    queryFn: () => getOAuthAuthorizationRequest({ data: request }),
    retry: false,
  });

  useEffect(() => {
    let alive = true;
    void supabase.auth.getUser().then(({ data }) => {
      if (!alive) return;
      if (!data.user) {
        const returnTo = `${window.location.pathname}${window.location.search}`;
        navigate({ to: "/auth", search: { returnTo } as never, replace: true });
        return;
      }
      setAuth({ checked: true, email: data.user.email ?? null });
    });
    return () => {
      alive = false;
    };
  }, [navigate]);

  const error = details.error instanceof Error ? details.error.message : null;
  async function approve() {
    setBusy(true);
    try {
      const result = await approveOAuthAuthorization({ data: request });
      window.location.assign(result.redirectTo);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر منح الصلاحية");
      setBusy(false);
    }
  }
  async function decline() {
    setBusy(true);
    try {
      const result = await denyOAuthAuthorization({ data: request });
      window.location.assign(result.redirectTo);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذر إلغاء الطلب");
      setBusy(false);
    }
  }

  return (
    <main dir="rtl" className="flex min-h-screen items-center justify-center bg-muted/30 p-4">
      <Card className="w-full max-w-lg space-y-5 p-5 sm:p-7">
        <header className="flex items-center gap-3">
          <img src={BRAND.icon} alt="" className="size-11" />
          <div>
            <p className="font-display text-lg font-extrabold">Modrator</p>
            <p className="text-xs text-muted-foreground">موافقة على ربط تطبيق</p>
          </div>
        </header>
        {!auth.checked || details.isLoading ? <LoadingState rows={2} /> : null}
        {error ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 text-sm"
          >
            تعذر التحقق من طلب الربط: {error}. لا توافق على طلب غير متوقع؛ أعد المحاولة من التطبيق
            الطالب.
          </div>
        ) : details.data && auth.checked ? (
          <>
            <div className="rounded-xl border bg-card p-4 text-center">
              <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
                <Link2 className="size-6" />
              </div>
              <h1 className="text-lg font-bold">{details.data.clientName} يطلب الوصول إلى حسابك</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                حساب Modrator: {auth.email ?? "البريد غير متاح"}
              </p>
            </div>
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="size-4" />
                الصلاحية المطلوبة
              </h2>
              <ul className="list-disc space-y-1 pe-6 text-sm text-muted-foreground">
                {details.data.scopes.map((scope) => (
                  <li key={scope.id}>{scope.label}</li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">
                لن يتمكن التطبيق من قراءة بيانات مساحة العمل أو محادثاتك. يمكنك إلغاء التفويض لاحقاً
                من صفحة التكاملات.
              </p>
            </section>
            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button variant="outline" className="flex-1" disabled={busy} onClick={decline}>
                إلغاء والعودة
              </Button>
              <Button className="flex-1" disabled={busy} onClick={approve}>
                {busy ? "جارٍ التنفيذ…" : "موافقة ومنح الصلاحية"}
              </Button>
            </div>
          </>
        ) : null}
      </Card>
    </main>
  );
}
