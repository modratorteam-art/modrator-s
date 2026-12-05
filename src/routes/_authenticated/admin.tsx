import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { usePlatformRole } from "@/lib/billing";
import { ErrorState, LoadingState } from "@/components/app/states";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({
    meta: [
      { title: "إدارة المنصة المالية — Modrator" },
      { name: "description", content: "التسعير والملخص المالي وطلبات الشحن وأكواد دعم Rady Ads" },
      { property: "og:title", content: "إدارة المنصة المالية — Modrator" },
      {
        property: "og:description",
        content: "التسعير والملخص المالي وطلبات الشحن وأكواد دعم Rady Ads",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AdminLayout,
});

const TABS = [
  { to: "/admin/finance", label: "الملخص المالي" },
  { to: "/admin/pricing", label: "التسعير" },
  { to: "/admin/openai", label: "إعدادات OpenAI" },
  { to: "/admin/meta", label: "تطبيق Meta" },
  { to: "/admin/oauth-apps", label: "تطبيقات OAuth" },
  { to: "/admin/payments", label: "طلبات الشحن" },
  { to: "/admin/accounts", label: "الحسابات" },
  { to: "/admin/support-codes", label: "أكواد الدعم" },
  { to: "/admin/cash-numbers", label: "أرقام الشحن" },
] as const;

function AdminLayout() {
  const role = usePlatformRole();
  if (role.isLoading)
    return (
      <main className="mx-auto max-w-5xl p-4">
        <LoadingState />
      </main>
    );
  if (role.error)
    return (
      <main className="mx-auto max-w-5xl p-4">
        <ErrorState error={role.error} />
      </main>
    );
  if (!role.data?.isAdmin)
    return (
      <main className="mx-auto max-w-xl space-y-3 p-6 text-center" dir="rtl">
        <p className="font-semibold">هذه الصفحات لمدير المنصة فقط.</p>
        <Button asChild variant="outline">
          <Link to="/app">العودة للوحة التحكم</Link>
        </Button>
      </main>
    );
  return (
    <div className="min-h-screen bg-background" dir="rtl">
      <header className="sticky top-0 z-20 border-b bg-card/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2">
          <p className="font-display font-extrabold text-brand-gradient">إدارة المنصة</p>
          <Link to="/app" className="ms-auto text-xs text-muted-foreground">
            العودة للتطبيق
          </Link>
        </div>
        <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-3 pb-2">
          {TABS.map((t) => (
            <Link
              key={t.to}
              to={t.to}
              className="shrink-0 rounded-full border px-3 py-1 text-xs text-muted-foreground"
              activeProps={{
                className:
                  "shrink-0 rounded-full border px-3 py-1 text-xs border-brand bg-brand/10 text-brand",
              }}
            >
              {t.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-5xl p-4 pb-16">
        <Outlet />
      </main>
    </div>
  );
}
