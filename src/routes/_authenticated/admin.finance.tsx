import { createFileRoute } from "@tanstack/react-router";
import { egp, useAdminFinance } from "@/lib/billing";
import { Card } from "@/components/ui/card";
import { ErrorState, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/admin/finance")({
  head: () => ({ meta: [{ title: "الملخص المالي — إدارة Modrator" }, { name: "description", content: "إيداعات واستهلاك ودعم Rady Ads وتكلفة المزوّد" }, { property: "og:title", content: "الملخص المالي — إدارة Modrator" }, { property: "og:description", content: "إيداعات واستهلاك ودعم Rady Ads وتكلفة المزوّد" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Finance,
});

const usd = (v: number) => `$${v.toFixed(4)}`;
function S({ l, v, h }: { l: string; v: string; h?: string | undefined }) {
  return <Card className="space-y-1 p-3 shadow-sm"><p className="text-xs text-muted-foreground">{l}</p><p className="font-bold" dir="ltr">{v}</p>{h && <p className="text-xs text-muted-foreground">{h}</p>}</Card>;
}

function Finance() {
  const q = useAdminFinance();
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  return (
    <div className="space-y-4">
      <PageHeader title="الملخص المالي" subtitle="كل المبالغ بالجنيه المصري ما لم يُذكر غير ذلك" />
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <S l="الشحنات المقبولة" v={egp(d.deposits.approved)} h={`${d.deposits.approvedCount} طلب`} />
        <S l="الشحنات المعلقة" v={egp(d.deposits.pending)} h={`${d.deposits.pendingCount} طلب`} />
        <S l="الطلبات المرفوضة" v={String(d.deposits.rejectedCount)} />
        <S l="الأرصدة المدفوعة الحالية" v={egp(d.balances.paid)} />
        <S l="المبالغ المحجوزة" v={egp(d.balances.held)} />
        <S l="الإيراد قبل الدعم" v={egp(d.ai.gross)} />
        <S l="دعم Rady Ads" v={egp(d.ai.support)} />
        <S l="المخصوم من المستخدمين (صافي بعد الدعم)" v={egp(d.ai.charged)} />
        <S l="مبالغ لم تُحصَّل (تجاوز الحجز)" v={egp(d.ai.uncollected)} />
        <S l="عمليات ناجحة / فاشلة" v={`${d.ai.ok} / ${d.ai.failed}`} h={d.ai.unpriced ? `${d.ai.unpriced} بلا سعر معتمد` : undefined} />
        <S l="تكلفة المزوّد المؤكدة" v={usd(d.cost.actualUsd)} h={d.cost.opsWithoutActualCost ? `${d.cost.opsWithoutActualCost} عملية بلا تكلفة فعلية` : undefined} />
        <S l="التكلفة التقديرية (من الأسعار المعتمدة)" v={usd(d.cost.estimatedUsd)} h="ليست تكلفة فعلية" />
      </div>
      <Card className="p-3 text-sm shadow-sm">
        الربح الفعلي: {d.cost.profitAvailable ? "متاح" : <strong>غير متاح</strong>} — {d.cost.profitAvailable ? "" : "لا تتوفر تكلفة فعلية موثوقة من المزوّد لكل العمليات؛ الإيراد والتكلفة التقديرية معروضان منفصلين."}
      </Card>
      <Card className="overflow-x-auto p-0 shadow-sm">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs"><tr>{["الشهر", "الإيداعات", "قبل الدعم", "دعم Rady Ads", "المخصوم", "تكلفة فعلية $", "تكلفة تقديرية $"].map((h) => <th key={h} className="p-2 text-start">{h}</th>)}</tr></thead>
          <tbody>
            {!d.months.length ? <tr><td className="p-3 text-muted-foreground" colSpan={7}>لا توجد بيانات بعد.</td></tr> : d.months.map((m) => (
              <tr key={m.month} className="border-t" dir="ltr">
                <td className="p-2">{m.month}</td><td className="p-2">{m.deposits.toFixed(2)}</td><td className="p-2">{m.gross.toFixed(2)}</td>
                <td className="p-2">{m.support.toFixed(2)}</td><td className="p-2">{m.charged.toFixed(2)}</td>
                <td className="p-2">{m.unknownCostOps ? "—" : m.actualCostUsd.toFixed(4)}</td><td className="p-2">{m.estimatedCostUsd.toFixed(4)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
