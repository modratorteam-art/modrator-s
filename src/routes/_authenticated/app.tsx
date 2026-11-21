import { BRAND } from "@/lib/brand";
import { createFileRoute, Link, Outlet, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { accountQuery, useSetActiveWorkspace } from "@/lib/account";
import { SYSTEMS } from "@/lib/systems";
import { usePlatformRole } from "@/lib/billing";
import { ScopeContext, type Scope } from "@/lib/scope";
import { Button } from "@/components/ui/button";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarProvider, SidebarTrigger, useSidebar,
} from "@/components/ui/sidebar";
import { LoadingState, ErrorState, EmptyState } from "@/components/app/states";
import { HandoverAlert } from "@/components/app/handover-troubleshoot";

export const Route = createFileRoute("/_authenticated/app")({
  head: () => ({
    meta: [
      { title: "لوحة التحكم — Modrator" },
      { name: "description", content: "مساحة عملك في Modrator" },
      { property: "og:title", content: "لوحة التحكم — Modrator" },
      { property: "og:description", content: "مساحة عملك في Modrator" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AppLayout,
});

function NavLink({ to, label, exact }: { to: string; label: string; exact?: boolean }) {
  const { setOpenMobile } = useSidebar();
  const match = useMatchRoute();
  const active = !!match({ to, fuzzy: !exact });
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} className="h-12 px-4 text-base">
        <Link to={to} onClick={() => setOpenMobile(false)}>{label}</Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function AppLayout() {
  const { data, isLoading, error, refetch } = useQuery(accountQuery);
  const setWorkspace = useSetActiveWorkspace();
  const navigate = useNavigate();
  const match = useMatchRoute();
  const role = usePlatformRole();

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/auth" });
  }

  if (isLoading) return <main className="mx-auto max-w-3xl p-4"><LoadingState /></main>;
  if (error || !data) return <main className="mx-auto max-w-3xl p-4"><ErrorState error={error} onRetry={() => refetch()} /></main>;
  if (!data.activeWorkspace)
    return <main className="mx-auto max-w-3xl p-4"><EmptyState title="لا توجد مساحة عمل مرتبطة بحسابك" /></main>;

  const scope: Scope = {
    userId: data.userId,
    workspaceId: data.activeWorkspace.id,
    system: data.activeSystem,
    role: data.activeWorkspace.role,
  };

  // An open conversation takes the whole screen: no menu, no header.
  const chatOpen = !!match({ to: "/app/conversations/$id" });
  if (chatOpen) return <ScopeContext.Provider value={scope}><Outlet /></ScopeContext.Provider>;

  const t = SYSTEMS[scope.system].terms;
  const nav = [
    { to: "/app", label: "الرئيسية", exact: true },
    { to: "/app/conversations", label: "المحادثات" },
    { to: "/app/customers", label: "العملاء" },
    { to: "/app/catalog", label: t.items },
    { to: "/app/operations", label: t.orders },
    { to: "/app/guidance", label: "بطاقات التوجيه" },
    { to: "/app/knowledge/assistant", label: "مساعد تطوير المعرفة" },
    { to: "/app/knowledge/review", label: "مركز مراجعة المعرفة" },
    { to: "/app/offers", label: "العروض المرتبطة" },
    { to: "/app/policies", label: "السياسات" },
    { to: "/app/wallet", label: "المحفظة" },
    { to: "/app/health", label: "سلامة الربط والإرسال" },
    { to: "/app/settings", label: "الإعدادات" },
    ...(role.data?.isAdmin ? [{ to: "/admin/finance", label: "إدارة المنصة المالية" }] : []),
  ];

  return (
    <ScopeContext.Provider value={scope}>
      <SidebarProvider>
        <Sidebar side="right" aria-label="القائمة الرئيسية">
        <SidebarHeader className="space-y-3 p-4">
            <div className="flex items-center gap-2"><img src={BRAND.icon} alt="" className="h-9 w-9" /><p className="font-display text-xl font-extrabold text-sidebar-foreground">Modrator</p></div>
            {data.workspaces.length > 1 ? (
              <select
                aria-label="الحساب"
                value={data.activeWorkspace.id}
                onChange={(e) => setWorkspace.mutate(e.target.value, { onError: (er) => toast.error(`تعذر التبديل: ${er.message}`) })}
                className="w-full rounded-lg border bg-card px-2 py-1.5 text-sm text-card-foreground"
              >
                {data.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            ) : (
              <p className="text-xs text-sidebar-foreground/70">{data.activeWorkspace.name}</p>
            )}
          </SidebarHeader>
          <SidebarContent className="px-2">
            <SidebarMenu className="gap-1.5">
              {nav.map((n) => <NavLink key={n.to} {...n} />)}
            </SidebarMenu>
          </SidebarContent>
          <SidebarFooter className="p-3">
            <Button variant="sidebar" size="sm" onClick={signOut}>خروج</Button>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset>
          <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b bg-card/95 px-3 backdrop-blur">
            <SidebarTrigger aria-label="فتح القائمة" />
            <img src={BRAND.logo} alt="Modrator" className="h-7 w-auto" />
          </header>
          <main className="mx-auto w-full max-w-3xl p-4 pb-16">
            <HandoverAlert />
            <Outlet />
          </main>
        </SidebarInset>
      </SidebarProvider>
    </ScopeContext.Provider>
  );
}
