import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { useCashNumbers, useDeleteCash, useSaveCash } from "@/lib/billing";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ErrorState, Field, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/admin/cash-numbers")({
  head: () => ({ meta: [{ title: "أرقام الشحن — إدارة Modrator" }, { name: "description", content: "إدارة أرقام فودافون كاش ووسائل التحويل" }, { property: "og:title", content: "أرقام الشحن — إدارة Modrator" }, { property: "og:description", content: "إدارة أرقام فودافون كاش ووسائل التحويل" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: CashNumbers,
});

type Row = { id?: string; method: string; number: string; owner_name: string | null; internal_note: string | null; is_active: boolean; sort_order: number };
const blank: Row = { method: "vodafone_cash", number: "", owner_name: "", internal_note: "", is_active: true, sort_order: 0 };

function Editor({ row, onDone }: { row: Row; onDone?: () => void }) {
  const save = useSaveCash();
  const del = useDeleteCash();
  const [v, setV] = useState<Row>(row);
  return (
    <Card className="space-y-2 p-3 shadow-sm">
      <div className="grid gap-2 md:grid-cols-3">
        <Field label="الوسيلة">
          <select className="w-full rounded-md border bg-background px-2 py-2 text-sm" value={v.method} onChange={(e) => setV({ ...v, method: e.target.value })}>
            <option value="vodafone_cash">فودافون كاش</option><option value="instapay">InstaPay</option><option value="etisalat_cash">اتصالات كاش</option><option value="orange_cash">أورنج كاش</option>
          </select>
        </Field>
        <Field label="الرقم"><Input dir="ltr" value={v.number} onChange={(e) => setV({ ...v, number: e.target.value })} /></Field>
        <Field label="اسم المالك الظاهر"><Input value={v.owner_name ?? ""} onChange={(e) => setV({ ...v, owner_name: e.target.value })} /></Field>
        <Field label="ملاحظة داخلية"><Input value={v.internal_note ?? ""} onChange={(e) => setV({ ...v, internal_note: e.target.value })} /></Field>
        <Field label="الترتيب"><Input type="number" dir="ltr" value={v.sort_order} onChange={(e) => setV({ ...v, sort_order: Number(e.target.value) })} /></Field>
        <label className="flex items-center gap-2 pt-6 text-sm"><Switch checked={v.is_active} onCheckedChange={(x) => setV({ ...v, is_active: x })} /> مفعّل</label>
      </div>
      <div className="flex gap-2">
        <Button size="sm" disabled={save.isPending} onClick={() => save.mutate({ ...v, owner_name: v.owner_name || null, internal_note: v.internal_note || null }, { onSuccess: () => { toast.success("تم الحفظ"); if (!v.id) { setV(blank); onDone?.(); } }, onError: (e) => toast.error(e.message) })}>حفظ</Button>
        {v.id && <Button size="sm" variant="ghost" onClick={() => del.mutate(v.id!, { onSuccess: (r) => toast.success(r.deactivated ? "الرقم مرتبط بطلبات سابقة فتم تعطيله" : "تم الحذف"), onError: (e) => toast.error(e.message) })}>حذف</Button>}
      </div>
    </Card>
  );
}

function CashNumbers() {
  const q = useCashNumbers();
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-3">
      <PageHeader title="أرقام الشحن" />
      <p className="text-sm font-semibold">إضافة رقم</p>
      <Editor row={blank} />
      {(q.data ?? []).map((r) => <Editor key={r.id + r.updated_at} row={r} />)}
    </div>
  );
}
