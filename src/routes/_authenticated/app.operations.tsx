import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useScope } from "@/lib/scope";
import { bookingsQuery, ordersQuery } from "@/lib/operations";
import { SYSTEMS } from "@/lib/systems";
import { BOOKING_STATUS, ORDER_STATUS, fmtDate, fmtMoney } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { FieldsTemplateButton, useCustomFields } from "@/components/app/dynamic-fields";
import { LoadingState, ErrorState, EmptyState, PageHeader, NotActiveNote } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/operations")({
  head: () => ({
    meta: [
      { title: "الطلبات والحجوزات — Modrator" },
      { name: "description", content: "متابعة الطلبات والحجوزات" },
      { property: "og:title", content: "الطلبات والحجوزات — Modrator" },
      { property: "og:description", content: "متابعة الطلبات والحجوزات" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Operations,
});

function Filter({ value, set, options }: { value: string; set: (v: string) => void; options: Record<string, string> }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto">
      {["all", ...Object.keys(options)].map((k) => (
        <button key={k} onClick={() => set(k)}
          className={`shrink-0 rounded-full border px-3 py-1 text-xs ${value === k ? "border-brand bg-brand/10 text-brand" : "text-muted-foreground"}`}>
          {k === "all" ? "الكل" : options[k]}
        </button>
      ))}
    </div>
  );
}

function Operations() {
  const s = useScope();
  const t = SYSTEMS[s.system].terms;
  return (
    <>
      <PageHeader title={t.orders} action={<FieldsTemplateButton scope="order" />} />
      <div className="mb-4"><NotActiveNote>تُسجَّل {t.orders} من مصادر موثوقة فقط عند تفعيل التكاملات. لا يمكن إنشاؤها أو تأكيدها يدويًا هنا.</NotActiveNote></div>
      {s.system === "ecommerce" ? <Orders /> : <Bookings />}
    </>
  );
}

function Orders() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(ordersQuery(s));
  const [f, setF] = useState("all");
  const list = (data ?? []).filter((o) => f === "all" || o.status === f);
  return (
    <>
      <Filter value={f} set={setF} options={ORDER_STATUS} />
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : list.length === 0 ? <EmptyState title="لا توجد طلبات" /> : (
        <div className="space-y-2">
          {list.map((o) => (
            <Card key={o.id} className="space-y-2 p-4 shadow-sm">
              <div className="flex justify-between gap-2">
                <p className="font-semibold">{o.reference ?? "بدون رقم"} · {fmtMoney(o.total, o.currency)}</p>
                <Badge variant="secondary">{ORDER_STATUS[o.status]}</Badge>
              </div>
              {o.customers && <Link to="/app/customers/$id" params={{ id: o.customers.id }} className="text-sm text-link">{o.customers.name}</Link>}
              {o.order_items.length > 0 && (
                <ul className="text-sm text-muted-foreground">
                  {o.order_items.map((i) => <li key={i.id}>{i.item_name} × {i.quantity}{i.unit_price != null ? ` · ${fmtMoney(i.unit_price, o.currency)}` : ""}</li>)}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">
                {fmtDate(o.created_at)}{o.status_source ? ` · مصدر التحديث: ${o.status_source}` : ""}{o.status_updated_at ? ` · ${fmtDate(o.status_updated_at)}` : ""}
              </p>
              <RecordFields id={o.id} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function Bookings() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(bookingsQuery(s));
  const [f, setF] = useState("all");
  const list = (data ?? []).filter((o) => f === "all" || o.status === f);
  return (
    <>
      <Filter value={f} set={setF} options={BOOKING_STATUS} />
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : list.length === 0 ? <EmptyState title="لا توجد حجوزات" /> : (
        <div className="space-y-2">
          {list.map((b) => (
            <Card key={b.id} className="space-y-1 p-4 shadow-sm">
              <div className="flex justify-between gap-2">
                <p className="font-semibold">{b.catalog_items?.name ?? "خدمة غير محددة"}</p>
                <Badge variant="secondary">{BOOKING_STATUS[b.status]}</Badge>
              </div>
              <p className="text-sm">الموعد: {fmtDate(b.scheduled_at)}</p>
              {b.customers && <Link to="/app/customers/$id" params={{ id: b.customers.id }} className="text-sm text-link">{b.customers.name}</Link>}
              {b.status_source && <p className="text-xs text-muted-foreground">مصدر التحديث: {b.status_source} · {fmtDate(b.status_updated_at)}</p>}
              <RecordFields id={b.id} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

/** Custom order/booking fields, editable per record (orders themselves come from integrations). */
function RecordFields({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="text-xs text-link" onClick={() => setOpen(true)}>الخانات الإضافية</button>;
  return <RecordFieldsForm id={id} onClose={() => setOpen(false)} />;
}
function RecordFieldsForm({ id, onClose }: { id: string; onClose: () => void }) {
  const cf = useCustomFields("order", id);
  return (
    <div className="space-y-2 border-t pt-2">
      {cf.inputs}
      <div className="flex gap-2">
        <Button size="sm" disabled={cf.busy} onClick={() => cf.persist(id).then(() => { toast.success("تم الحفظ"); onClose(); }, (e: Error) => toast.error(e.message))}>حفظ</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>إغلاق</Button>
      </div>
    </div>
  );
}
