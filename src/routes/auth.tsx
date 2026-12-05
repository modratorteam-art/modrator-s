import { BRAND } from "@/lib/brand";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { BusinessKindPicker } from "@/components/app/business-kind-picker";

export const Route = createFileRoute("/auth")({
  validateSearch: (search: Record<string, unknown>) => ({
    returnTo: typeof search["returnTo"] === "string" && search["returnTo"].length <= 4096 ? search["returnTo"] : "",
  }),
  head: () => ({
    meta: [
      { title: "تسجيل الدخول — Modrator" },
      { name: "description", content: "سجّل الدخول إلى حسابك في Modrator" },
      { property: "og:title", content: "تسجيل الدخول — Modrator" },
      { property: "og:description", content: "سجّل الدخول إلى حسابك في Modrator" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function safeDestination(value: string): string {
  if (!value || value.length > 4096 || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/app";
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin !== window.location.origin || url.hash) return "/app";
    if (!["/app", "/oauth/authorize", "/oauth/callback/dafter"].includes(url.pathname)) return "/app";
    return `${url.pathname}${url.search}`;
  } catch {
    return "/app";
  }
}

function AuthPage() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [kind, setKind] = useState<"services" | "ecommerce" | "">("");
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const search = Route.useSearch();
  const destination = safeDestination(search.returnTo);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "up" && !kind) { toast.error("اختر طبيعة نشاطك"); return; }
    setBusy(true);
    try {
      if (mode === "in") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        navigate({ to: destination as never, replace: true });
      } else {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}${destination}`,
            data: { business_name: businessName.trim(), business_system: kind },
          },
        });
        if (error) throw error;
        if (data.session) navigate({ to: destination as never, replace: true });
        else toast.success("تم إنشاء الحساب. تحقق من بريدك لتأكيده؛ سيعودك رابط التأكيد إلى الطلب الذي بدأت منه.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "حدث خطأ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-screen flex-col items-center bg-background">
      <div className="bg-brand-gradient brand-wave brand-curves flex w-full flex-col items-center px-4 pb-24 pt-12 text-center">
        <img src={BRAND.icon} alt="" className="mb-3 h-16 w-16 drop-shadow-lg" />
        <h1 className="text-3xl font-extrabold text-on-brand">Modrator</h1>
        <p className="mt-2 text-sm text-on-brand-muted">إدارة محادثات عملائك بالذكاء الاصطناعي</p>
      </div>
      <Card className="relative z-10 -mt-16 mb-10 w-[calc(100%-2rem)] max-w-sm p-6">
        <h2 className="text-xl font-extrabold">{mode === "in" ? "تسجيل الدخول" : "حساب جديد"}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {mode === "in" ? "سجّل الدخول إلى حسابك" : "أنشئ حسابًا جديدًا"}
        </p>
        <form onSubmit={submit} className="mt-6 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="email">البريد الإلكتروني</Label>
            <Input id="email" type="email" dir="ltr" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">كلمة المرور</Label>
            <Input id="password" type="password" dir="ltr" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          {mode === "up" && (
            <>
              <div className="space-y-2">
                <Label htmlFor="bname">اسم نشاطك</Label>
                <Input id="bname" required value={businessName} onChange={(e) => setBusinessName(e.target.value)} />
              </div>
              <BusinessKindPicker value={kind} onChange={setKind} />
            </>
          )}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "جارٍ التنفيذ..." : mode === "in" ? "دخول" : "إنشاء حساب"}
          </Button>
        </form>
        <button
          type="button"
          className="mt-4 w-full text-sm font-medium text-link hover:underline"
          onClick={() => setMode(mode === "in" ? "up" : "in")}
        >
          {mode === "in" ? "ليس لديك حساب؟ أنشئ حسابًا" : "لديك حساب؟ سجّل الدخول"}
        </button>
      </Card>
    </main>
  );
}
