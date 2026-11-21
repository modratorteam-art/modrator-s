import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useScope } from "@/lib/scope";
import { dashboardQuery } from "@/lib/operations";
import { SYSTEMS } from "@/lib/systems";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LoadingState, ErrorState, PageHeader, NotActiveNote } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/")({
  head: () => ({
    meta: [
      { title: "الرئيسية — Modrator" },
      { name: "description", content: "ملخص المحادثات والطلبات والحجوزات" },
      { property: "og:title", content: "الرئيسية — Modrator" },
      { property: "og:description", content: "ملخص المحادثات والطلبات والحجوزات" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

function Stat({ label, value, to, featured }: { label: string; value: number; to: string; featured?: boolean }) {
  if (featured)
    return (
      <Link to={to} className="col-span-2">
        <div className="bg-brand-gradient-diagonal brand-curves rounded-xl p-5 shadow-card transition-transform hover:-translate-y-0.5">
          <p className="text-sm text-on-brand-muted">{label}</p>
          <p className="mt-1 font-display text-4xl font-extrabold">{value}</p>
        </div>
      </Link>
    );
  return (
    <Link to={to}>
      <Card className="h-full p-4 transition-all hover:-translate-y-0.5 hover:shadow-soft">
        <p className="font-display text-2xl font-extrabold">{value}</p>
        <p className="mt-1 text-sm text-muted-foreground">{label}</p>
      </Card>
    </Link>
  );
}

function Dashboard() {
  const s = useScope();
  const sys = SYSTEMS[s.system];
  const { data, isLoading, error, refetch } = useQuery(dashboardQuery(s));
  return (
    <>
      <PageHeader
        title="الرئيسية"
        action={<Button asChild size="sm"><Link to="/app/knowledge/assistant">المساعد الذكي</Link></Button>}
      />
      {isLoading ? (
        <LoadingState rows={2} />
      ) : error || !data ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Stat featured label="كل المحادثات" value={data.conversations} to="/app/conversations" />
            <Stat label="محادثات بها رسائل جديدة" value={data.unread} to="/app/conversations" />
            <Stat label="تحتاج تدخلًا بشريًا" value={data.needsHuman} to="/app/conversations" />
            <Stat label="أسئلة ليس لها رد" value={data.unanswered} to="/app/unanswered" />
            <Stat label="محادثات مفتوحة" value={data.open} to="/app/conversations" />
            <Stat label={sys.terms.orders} value={data.ops} to="/app/operations" />
            <Stat label={`${sys.terms.orders} قيد الانتظار`} value={data.opsPending} to="/app/operations" />
            <Stat label="العملاء النشطون" value={data.customers} to="/app/customers" />
            <Stat label={sys.terms.items} value={data.items} to="/app/catalog" />
          </div>
          <NotActiveNote>حالة القنوات والرصيد ستظهر بعد ربط Messenger وWhatsApp وتفعيل الرصيد في المرحلة الرابعة.</NotActiveNote>
        </div>
      )}
    </>
  );
}
