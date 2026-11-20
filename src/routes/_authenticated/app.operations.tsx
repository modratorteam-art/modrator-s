import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useScope } from "@/lib/scope";
import { bookingsQuery, ordersQuery, useDeleteOperation, useUpdateBooking, useUpdateOrder } from "@/lib/operations";
import { parseAmount } from "@/lib/manual-edit";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Pencil, Trash2 } from "lucide-react";
import { SYSTEMS } from "@/lib/systems";
import { BOOKING_STATUS, ORDER_STATUS, fmtDate, fmtMoney } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { FieldsTemplateButton, useCustomFields } from "@/components/app/dynamic-fields";
import { LoadingState, ErrorState, EmptyState, PageHeader, Confirm, Field } from "@/components/app/states";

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
      <p className="mb-4 text-sm text-muted-foreground">تصل {t.orders} من التكاملات، ويمكن للمالك والمدير تعديل حالتها وبياناتها يدويًا أو حذفها.</p>
      {s.system === "ecommerce" ? <Orders /> : <Bookings />}
    </>
  );
}

function Orders() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(ordersQuery(s));
  const [f, setF] = useState("all");
  const [editing, setEditing] = useState<string | null>(null);
  const list = (data ?? []).filter((o) => f === "all" || o.status === f);
  return (
    <>
      <Filter value={f} set={setF} options={ORDER_STATUS} />
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : list.length === 0 ? <EmptyState title="لا توجد طلبات" /> : (
        <div className="space-y-2">
          {list.map((o) => editing === o.id ? <OrderEditor key={o.id} o={o} onClose={() => setEditing(null)} /> : (
            <Card key={o.id} className="space-y-2 p-4 shadow-sm">
              <div className="flex justify-between gap-2">
                <p className="font-semibold">{o.reference ?? "بدون رقم"} · {fmtMoney(o.total, o.currency)}</p>
                <span className="flex gap-1">
                  {o.is_test && <Badge variant="outline">تجريبي</Badge>}
                  <Badge variant="secondary">{ORDER_STATUS[o.status]}</Badge>
                </span>
              </div>
              {o.customers && <Link to="/app/customers/$id" params={{ id: o.customers.id }} className="text-sm text-link">{o.customers.name}</Link>}
              {o.order_items.length > 0 && (
                <ul className="text-sm text-muted-foreground">
                  {o.order_items.map((i) => <li key={i.id}>{i.item_name} × {i.quantity}{i.unit_price != null ? ` · ${fmtMoney(i.unit_price, o.currency)}` : ""}</li>)}
                </ul>
              )}
              {(o.recipient_name || o.phone || o.shipping_address) && (
                <div className="space-y-0.5 rounded-lg bg-muted/50 p-2 text-sm">
                  {o.recipient_name && <p>المستلم: {o.recipient_name}</p>}
                  {o.phone && <p>الهاتف: <span dir="ltr">{o.phone}</span></p>}
                  {o.shipping_address && <p>العنوان: {o.shipping_address}{o.shipping_city ? ` - ${o.shipping_city}` : ""}</p>}
                  {o.subtotal != null && <p className="text-muted-foreground">المنتجات {fmtMoney(o.subtotal, o.currency)} + الشحن {fmtMoney(o.shipping_amount, o.currency)}</p>}
                  {o.notes && <p className="text-muted-foreground">ملاحظات: {o.notes}</p>}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {fmtDate(o.created_at)}{o.status_source ? ` · مصدر التحديث: ${sourceLabel(o.status_source)}` : ""}{o.status_updated_at ? ` · ${fmtDate(o.status_updated_at)}` : ""}
              </p>
              <RecordFields id={o.id} />
              <OpActions id={o.id} label={`الطلب ${o.reference ?? ""}`.trim()} onEdit={() => setEditing(o.id)} />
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
  const [editing, setEditing] = useState<string | null>(null);
  const list = (data ?? []).filter((o) => f === "all" || o.status === f);
  return (
    <>
      <Filter value={f} set={setF} options={BOOKING_STATUS} />
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : list.length === 0 ? <EmptyState title="لا توجد حجوزات" /> : (
        <div className="space-y-2">
          {list.map((b) => editing === b.id ? <BookingEditor key={b.id} b={b} onClose={() => setEditing(null)} /> : (
            <Card key={b.id} className="space-y-1 p-4 shadow-sm">
              <div className="flex justify-between gap-2">
                <p className="font-semibold">{b.catalog_items?.name ?? "خدمة غير محددة"}</p>
                <Badge variant="secondary">{BOOKING_STATUS[b.status]}</Badge>
              </div>
              <p className="text-sm">الموعد: {fmtDate(b.scheduled_at)}</p>
              {b.customers && <Link to="/app/customers/$id" params={{ id: b.customers.id }} className="text-sm text-link">{b.customers.name}</Link>}
              {b.notes && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{b.notes}</p>}
              {b.status_source && <p className="text-xs text-muted-foreground">مصدر التحديث: {sourceLabel(b.status_source)} · {fmtDate(b.status_updated_at)}</p>}
              <RecordFields id={b.id} />
              <OpActions id={b.id} label="الحجز" onEdit={() => setEditing(b.id)} />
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

const sourceLabel = (src: string) => (src === "manual" ? "تعديل يدوي" : src === "conversation" ? "المحادثة" : src);

/** Edit + permanent delete, owner/admin only (RLS enforces it too). */
function OpActions({ id, label, onEdit }: { id: string; label: string; onEdit: () => void }) {
  const s = useScope();
  const del = useDeleteOperation(s);
  if (s.role !== "owner" && s.role !== "admin") return null;
  return (
    <div className="flex justify-end gap-1 border-t pt-2">
      <Button size="sm" variant="ghost" className="gap-1.5" onClick={onEdit}><Pencil className="size-4" />تعديل</Button>
      <Confirm destructive confirmLabel="حذف نهائي" title={`حذف ${label} نهائيًا؟`} description="سيُحذف السجل وكل بنوده من قاعدة البيانات. لا يمكن التراجع عن هذا."
        onConfirm={() => del.mutate(id, { onSuccess: () => toast.success("تم الحذف نهائيًا"), onError: (e) => toast.error(`فشل الحذف: ${e.message}`) })}
        trigger={<Button size="sm" variant="ghost" className="gap-1.5 text-destructive hover:text-destructive" disabled={del.isPending}><Trash2 className="size-4" />حذف</Button>} />
    </div>
  );
}

function StatusSelect({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: Record<string, string> }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger><SelectValue /></SelectTrigger>
      <SelectContent>{Object.entries(options).map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent>
    </Select>
  );
}

type OrderStatus = "pending" | "confirmed" | "shipped" | "delivered" | "cancelled";
function OrderEditor({ o, onClose }: { o: { id: string; status: OrderStatus; reference: string | null; total: number | null; currency: string }; onClose: () => void }) {
  const s = useScope();
  const save = useUpdateOrder(s);
  const [v, setV] = useState({ status: o.status, reference: o.reference ?? "", total: o.total == null ? "" : String(o.total) });
  const amount = parseAmount(v.total);
  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <Field label="الحالة"><StatusSelect value={v.status} onChange={(x) => setV({ ...v, status: x as OrderStatus })} options={ORDER_STATUS} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="رقم الطلب"><Input dir="ltr" value={v.reference} onChange={(e) => setV({ ...v, reference: e.target.value })} /></Field>
        <Field label={`الإجمالي (${o.currency})`}><Input dir="ltr" inputMode="decimal" value={v.total} onChange={(e) => setV({ ...v, total: e.target.value })} /></Field>
      </div>
      {amount === "invalid" && <p className="text-xs text-destructive">اكتب رقمًا صحيحًا أكبر من أو يساوي صفر.</p>}
      <div className="flex gap-2">
        <Button size="sm" disabled={save.isPending || amount === "invalid"} onClick={() => amount !== "invalid" && save.mutate(
          { id: o.id, prevStatus: o.status, status: v.status, reference: v.reference.trim() || null, total: amount },
          { onSuccess: () => { toast.success("تم حفظ الطلب"); onClose(); }, onError: (e) => toast.error(`فشل الحفظ: ${e.message}`) })}>حفظ</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>إلغاء</Button>
      </div>
    </Card>
  );
}

const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

type BookingStatus = "pending" | "confirmed" | "completed" | "cancelled" | "no_show";
function BookingEditor({ b, onClose }: { b: { id: string; status: BookingStatus; scheduled_at: string | null; notes: string | null }; onClose: () => void }) {
  const s = useScope();
  const save = useUpdateBooking(s);
  const [v, setV] = useState({ status: b.status, at: toLocalInput(b.scheduled_at), notes: b.notes ?? "" });
  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <Field label="الحالة"><StatusSelect value={v.status} onChange={(x) => setV({ ...v, status: x as BookingStatus })} options={BOOKING_STATUS} /></Field>
      <Field label="الموعد"><Input type="datetime-local" dir="ltr" value={v.at} onChange={(e) => setV({ ...v, at: e.target.value })} /></Field>
      <Field label="ملاحظات"><Textarea rows={2} value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} /></Field>
      <div className="flex gap-2">
        <Button size="sm" disabled={save.isPending} onClick={() => save.mutate(
          { id: b.id, prevStatus: b.status, status: v.status, scheduled_at: v.at ? new Date(v.at).toISOString() : null, notes: v.notes.trim() || null },
          { onSuccess: () => { toast.success("تم حفظ الحجز"); onClose(); }, onError: (e) => toast.error(`فشل الحفظ: ${e.message}`) })}>حفظ</Button>
        <Button size="sm" variant="ghost" onClick={onClose}>إلغاء</Button>
      </div>
    </Card>
  );
}
