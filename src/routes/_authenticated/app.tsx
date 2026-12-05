import { useState, type ReactNode } from "react";
import { BRAND } from "@/lib/brand";
import { createFileRoute, Link, Outlet, useMatchRoute, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { accountQuery, useSetActiveWorkspace } from "@/lib/account";
import { SYSTEMS } from "@/lib/systems";
import { usePlatformRole } from "@/lib/billing";
import { ScopeContext, type Scope } from "@/lib/scope";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { LoadingState, ErrorState, EmptyState } from "@/components/app/states";
import { HandoverAlert } from "@/components/app/handover-troubleshoot";
import { getRepoUpdate } from "@/lib/repo-update.functions";
import { formatUpdateTime } from "@/lib/repo-update";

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
        <Link to={to} onClick={() => setOpenMobile(false)}>
          {label}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

function SourceNavLink({ to, label }: { to: string; label: string }) {
  const { setOpenMobile } = useSidebar();
  const match = useMatchRoute();
  const active = !!match({ to, fuzzy: true });
  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton asChild isActive={active} className="h-10 px-3 text-sm">
        <Link to={to} onClick={() => setOpenMobile(false)}>
          {label}
        </Link>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  );
}

function LastUpdate() {
  const q = useQuery({
    queryKey: ["repo-update"],
    queryFn: () => getRepoUpdate(),
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  const u = q.data?.update;
  if (!u)
    return (
      <p className="px-1 text-[11px] text-sidebar-foreground/50">
        {q.isLoading ? "آخر تحديث: …" : "آخر تحديث: غير متاح"}
      </p>
    );
  return (
    <p
      className="px-1 text-[11px] leading-tight text-sidebar-foreground/60"
      title={`${u.source === "lovable" ? "من Lovable" : "دفع من أداة خارجية"}${u.repo ? ` — ${u.repo}` : ""}`}
    >
      آخر تحديث: <time dateTime={u.at}>{formatUpdateTime(u.at)}</time> ·{" "}
      {u.source === "lovable" ? "Lovable" : "خارجي"}
    </p>
  );
}

export function AppLayout({ children }: { children?: ReactNode } = {}) {
  const match = useMatchRoute();
  const [sourcesOpen, setSourcesOpen] = useState(
    () =>
      !!match({ to: "/app/catalog", fuzzy: true }) ||
      !!match({ to: "/app/operations", fuzzy: true }) ||
      !!match({ to: "/app/customers", fuzzy: true }) ||
      !!match({ to: "/app/policies", fuzzy: true }) ||
      !!match({ to: "/app/sales", fuzzy: true }) ||
      !!match({ to: "/app/guidance", fuzzy: true }),
  );
  const [architecturesOpen, setArchitecturesOpen] = useState(
    () =>
      !!match({ to: "/app/guidance-architecture", fuzzy: true }) ||
      !!match({ to: "/app/architecture", fuzzy: true }),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { data, isLoading, error, refetch } = useQuery(accountQuery);
  const setWorkspace = useSetActiveWorkspace();
  const navigate = useNavigate();
  const role = usePlatformRole();
  const oauthSettingsActive =
    !!match({ to: "/settings/integrations", fuzzy: true }) ||
    !!match({ to: "/settings/oauth", fuzzy: true });

  async function signOut() {
    await supabase.auth.signOut();
    navigate({ to: "/auth" });
  }

  if (isLoading)
    return (
      <main className="mx-auto max-w-3xl p-4">
        <LoadingState />
      </main>
    );
  if (error || !data)
    return (
      <main className="mx-auto max-w-3xl p-4">
        <ErrorState error={error} onRetry={() => refetch()} />
      </main>
    );
  if (!data.activeWorkspace)
    return (
      <main className="mx-auto max-w-3xl p-4">
        <EmptyState title="لا توجد مساحة عمل مرتبطة بحسابك" />
      </main>
    );

  const scope: Scope = {
    userId: data.userId,
    workspaceId: data.activeWorkspace.id,
    system: data.activeSystem,
    role: data.activeWorkspace.role,
  };

  // An open conversation takes the whole screen: no menu, no header.
  const chatOpen = !!match({ to: "/app/conversations/$id" });
  if (chatOpen)
    return (
      <ScopeContext.Provider value={scope}>
        <Outlet />
      </ScopeContext.Provider>
    );

  const t = SYSTEMS[scope.system].terms;
  const sourceNav = [
    { to: "/app/catalog", label: t.items },
    { to: "/app/operations", label: t.orders },
    { to: "/app/customers", label: "العملاء" },
    { to: "/app/policies", label: "السياسات والشحن" },
    { to: "/app/sales", label: "عروض السيلز" },
    { to: "/app/guidance", label: "بطاقات التوجيه" },
  ];
  const architectureNav = [
    { to: "/app/guidance-architecture", label: "إنشاء البطاقة" },
    { to: "/app/architecture", label: "الرد على العملاء" },
  ];
  const settingsNav = [
    { to: "/app/wallet", label: "المحفظة" },
    { to: "/app/health", label: "سلامة الربط والإرسال" },
    { to: "/app/api", label: "الاتصال بالـ API" },
    { to: "/app/settings", label: "الإعدادات" },
    { to: "/settings/integrations", label: "تكاملات OAuth" },
  ];
  const nav = [
    { to: "/app", label: "الرئيسية", exact: true },
    { to: "/app/conversations", label: "المحادثات" },
  ];

  return (
    <ScopeContext.Provider value={scope}>
      <SidebarProvider>
        <Sidebar side="right" aria-label="القائمة الرئيسية">
          <SidebarHeader className="space-y-3 p-4">
            <div className="flex items-center gap-2">
              <img src={BRAND.icon} alt="" className="h-9 w-9" />
              <p className="font-display text-xl font-extrabold text-sidebar-foreground">
                Modrator
              </p>
            </div>
            {data.workspaces.length > 1 ? (
              <select
                aria-label="الحساب"
                value={data.activeWorkspace.id}
                onChange={(e) =>
                  setWorkspace.mutate(e.target.value, {
                    onError: (er) => toast.error(`تعذر التبديل: ${er.message}`),
                  })
                }
                className="w-full rounded-lg border bg-card px-2 py-1.5 text-sm text-card-foreground"
              >
                {data.workspaces.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-sidebar-foreground/70">{data.activeWorkspace.name}</p>
            )}
          </SidebarHeader>
          <SidebarContent className="px-2">
            <SidebarMenu className="gap-1.5">
              {nav.map((n) => (
                <NavLink key={n.to} {...n} />
              ))}
              <SidebarMenuItem>
                <Collapsible open={sourcesOpen} onOpenChange={setSourcesOpen}>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton className="h-12 px-4 text-base" aria-label="المصادر">
                      <span>المصادر</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`mr-auto size-4 shrink-0 transition-transform ${sourcesOpen ? "rotate-180" : ""}`}
                      />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub className="mx-2 my-1 translate-x-0 border-r border-l-0 px-2">
                      {sourceNav.map((n) => (
                        <SourceNavLink key={n.to} {...n} />
                      ))}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </Collapsible>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <Collapsible open={architecturesOpen} onOpenChange={setArchitecturesOpen}>
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton className="h-12 px-4 text-base" aria-label="المعماريات">
                      <span>المعماريات</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`mr-auto size-4 shrink-0 transition-transform ${architecturesOpen ? "rotate-180" : ""}`}
                      />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub className="mx-2 my-1 translate-x-0 border-r border-l-0 px-2">
                      {architectureNav.map((n) => (
                        <SourceNavLink key={n.to} {...n} />
                      ))}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </Collapsible>
              </SidebarMenuItem>
              <SidebarMenuItem>
                <Collapsible
                  open={settingsOpen || oauthSettingsActive}
                  onOpenChange={setSettingsOpen}
                >
                  <CollapsibleTrigger asChild>
                    <SidebarMenuButton className="h-12 px-4 text-base" aria-label="اعدادات الضبط">
                      <span>اعدادات الضبط</span>
                      <ChevronDown
                        aria-hidden="true"
                        className={`mr-auto size-4 shrink-0 transition-transform ${settingsOpen ? "rotate-180" : ""}`}
                      />
                    </SidebarMenuButton>
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    <SidebarMenuSub className="mx-2 my-1 translate-x-0 border-r border-l-0 px-2">
                      {settingsNav.map((n) => (
                        <SourceNavLink key={n.to} {...n} />
                      ))}
                      {role.data?.isAdmin && (
                        <SourceNavLink to="/settings/oauth" label="إدارة OAuth" />
                      )}
                    </SidebarMenuSub>
                  </CollapsibleContent>
                </Collapsible>
              </SidebarMenuItem>
              {role.data?.isAdmin && <NavLink to="/admin/finance" label="إدارة المنصة المالية" />}
            </SidebarMenu>
          </SidebarContent>
          <SidebarFooter className="gap-2 p-3">
            <Button variant="sidebar" size="sm" onClick={signOut}>
              خروج
            </Button>
            <LastUpdate />
          </SidebarFooter>
        </Sidebar>
        <SidebarInset>
          <header className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b bg-card/95 px-3 backdrop-blur">
            <SidebarTrigger aria-label="فتح القائمة" />
            <img src={BRAND.logo} alt="Modrator" className="h-7 w-auto" />
          </header>
          <main
            className={`mx-auto w-full p-4 pb-16 ${oauthSettingsActive && match({ to: "/settings/oauth", fuzzy: true }) ? "max-w-5xl" : "max-w-3xl"}`}
          >
            <HandoverAlert />
            {children ?? <Outlet />}
          </main>
        </SidebarInset>
      </SidebarProvider>
    </ScopeContext.Provider>
  );
}
