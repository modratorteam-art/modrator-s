import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActiveSwitch } from "@/components/app/active-switch";
import { useScope } from "@/lib/scope";
import { bookingsQuery, ordersQuery, useDeleteOperation, useUpdateBooking, useUpdateOrder } from "@/lib/operations";
import { orderTotals, parseAmount, parseQuantity } from "@/lib/manual-edit";
import type { Database } from '@/integrations/supabase/types';
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronDown, ClipboardList, Pencil, Trash2, X } from "lucide-react";
import { SYSTEMS } from "@/lib/systems";
import { BOOKING_STATUS, ORDER_STATUS, fmtDate, fmtMoney } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { FieldsTemplateButton, useCustomFields } from "@/components/app/dynamic-fields";
import { OrdersCsvBar } from "@/components/app/orders-csv";
import { OrderCopyButton } from "@/components/app/order-copy-button";
import { useFlushPixel } from "@/lib/pixel";
import { LoadingState, ErrorState, EmptyState, PageHeader, Confirm, Field } from "@/components/app/states";
import { cn } from "@/lib/utils";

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

function syncStatusLabel(status: string): string {
  switch (status) {
    case "send_succeeded": return "إرسال ناجح";
    case "send_failed": return "فشل الإرسال";
    case "update_succeeded": return "تحديث ناجح";
    case "update_failed": return "فشل التحديث";
    default: return status;
  }
}

function Orders() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(ordersQuery(s));
  const [f, setF] = useState("all");
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const list = ((data ?? []).filter((o) => f === "all" || o.status === f)) as Array<
    NonNullable<typeof data>[number] & {
      dafter_status: string | null;
      collected_amount: number | null;
      last_sync_status: "send_succeeded" | "send_failed" | "update_succeeded" | "update_failed" | null;
      last_sync_app: string | null;
      last_sync_at: string | null;
      last_sync_error: string | null;
    }
  >;
  return (
    <>
      {data && <OrdersCsvBar orders={data} />}
      <Filter value={f} set={setF} options={ORDER_STATUS} />
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : list.length === 0 ? <EmptyState title="لا توجد طلبات" /> : (
        <div className="space-y-2">
          {list.map((o) => editing === o.id ? <OrderEditor key={o.id} o={o} onClose={() => setEditing(null)} /> : (
            <article key={o.id} className={cn("overflow-hidden rounded-3xl border border-border bg-card transition-shadow", open.has(o.id) && "shadow-sm")}>
              <div className="space-y-3 p-4">
                <button type="button" className="flex w-full items-center gap-3 text-start" aria-expanded={open.has(o.id)} onClick={() => toggle(o.id)}>
                  <span className="grid size-10 shrink-0 place-items-center rounded-2xl bg-muted/60 text-muted-foreground"><ClipboardList className="size-4" /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">#{o.reference ?? o.id.slice(0, 6)} · {o.recipient_name ?? o.customers?.name ?? "عميل بدون اسم"}</span>
                    <span className="block truncate text-sm text-muted-foreground">{fmtDate(o.created_at)} · {o.shipping_city ?? o.shipping_address ?? "—"}</span>
                  </span>
                  <span className={cn("grid size-7 shrink-0 place-items-center rounded-full bg-muted text-muted-foreground transition-transform duration-300", open.has(o.id) && "rotate-180")}><ChevronDown className="size-3.5" /></span>
                </button>
                <p className="text-lg font-bold">{fmtMoney(o.total, o.currency)}</p>
                <div className="flex items-center justify-between gap-3 rounded-full border border-border/80 bg-muted/30 px-3 py-1.5 text-xs font-bold">
                  <span>الحالة: {ORDER_STATUS[o.status] ?? o.status}</span>
                  {o.dafter_status && <span className="text-[10px] text-muted-foreground">(Dafter: {dafterStatusLabel(o.dafter_status)})</span>}
                </div>
                {o.last_sync_status && <div className="flex flex-wrap items-center gap-x-2 text-xs">
                  <span className={cn("font-semibold", o.last_sync_status.endsWith("failed") ? "text-destructive" : "text-brand")}>حالة الإرسال: {syncStatusLabel(o.last_sync_status)}</span>
                  <span className="text-[10px] text-muted-foreground">{o.last_sync_app ?? "Dafter"}{o.last_sync_at ? ` · ${fmtDate(o.last_sync_at)}` : ""}</span>
                </div>}
              </div>
              {open.has(o.id) && (
                <div className="space-y-4 border-t border-border/60 p-4">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">المستفيد</span>
                      <span className="block truncate text-sm font-semibold text-foreground">{o.recipient_name ?? o.customers?.name ?? "—"}</span>
                      {o.customers && <Link to="/app/customers/$id" params={{ id: o.customers.id }} className="block truncate text-xs text-link">ملف العميل</Link>}
                    </div>
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">المحافظة / المدينة</span>
                      <span className="block truncate text-sm font-semibold text-foreground">{o.shipping_city ?? "—"}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">المنطقة / العنوان</span>
                      <span className="block truncate text-sm font-semibold text-foreground">{o.shipping_address ?? "—"}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">رقم الهاتف</span>
                      <span className="block truncate text-sm font-semibold text-foreground" dir="ltr">{o.phone ?? "—"}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">إجمالي المنتجات</span>
                      <span className="block truncate text-sm font-semibold text-foreground">{o.subtotal != null ? fmtMoney(o.subtotal, o.currency) : "—"}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">تكلفة الشحن</span>
                      <span className="block truncate text-sm font-semibold text-foreground">{o.shipping_amount != null ? fmtMoney(o.shipping_amount, o.currency) : "—"}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">الإجمالي الكلي</span>
                      <span className="block truncate text-sm font-semibold text-foreground">{fmtMoney(o.total, o.currency)}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">الحالة التشغيلية</span>
                      <span className="block truncate text-sm font-semibold text-foreground">{ORDER_STATUS[o.status] ?? o.status}</span>
                    </div>
                    <div className="min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">حالة الإرسال</span>
                      <span className={cn("block truncate text-sm font-semibold", o.last_sync_status?.endsWith("failed") ? "text-destructive" : "text-brand")}>{o.last_sync_status ? syncStatusLabel(o.last_sync_status) : "—"}</span>
                      {o.last_sync_status && (
                        <span className="block truncate text-[10px] text-muted-foreground">{o.last_sync_app ?? "Dafter"}{o.last_sync_at ? ` · ${fmtDate(o.last_sync_at)}` : ""}</span>
                      )}
                      {o.last_sync_status?.endsWith("failed") && o.last_sync_error && <span className="block text-[11px] text-destructive">{o.last_sync_error}</span>}
                    </div>
                    {o.collected_amount != null && o.dafter_status && (
                      <div className="min-w-0">
                        <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">المبلغ المحصل من Dafter</span>
                        <span className="block truncate text-sm font-semibold text-foreground">{fmtMoney(o.collected_amount, o.currency)}</span>
                      </div>
                    )}
                    {o.notes && <div className="col-span-2 min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">الملاحظات</span>
                      <span className="block truncate text-sm font-semibold text-foreground">{o.notes}</span>
                    </div>}
                    {o.order_items.length > 0 && <div className="col-span-2 min-w-0">
                      <span className="mb-0.5 block truncate text-[11px] text-muted-foreground">بنود المنتجات</span>
                      <ul className="space-y-1 text-sm font-semibold text-foreground">
                        {o.order_items.map((i) => <li key={i.id} className="truncate">{i.item_name} × {i.quantity}{i.unit_price != null ? ` · ${fmtMoney(i.unit_price, o.currency)}` : ""}</li>)}
                      </ul>
                    </div>}
                  </div>
                  {o.status_source && <p className="text-xs text-muted-foreground">مصدر تحديث الحالة: {sourceLabel(o.status_source)}{o.status_updated_at ? ` · ${fmtDate(o.status_updated_at)}` : ""}</p>}
                  <RecordFields id={o.id} />
                  <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                    <OrderCopyButton order={o} />
                    <div className="flex items-center gap-2">
                      <ActiveSwitch scope={s} source="orders" id={o.id} active={o.is_active} />
                      <OpActions inline id={o.id} label={`الطلب ${o.reference ?? ""}`.trim()} onEdit={() => setEditing(o.id)} />
                    </div>
                  </div>
                </div>
              )}
            </article>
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
                <ActiveSwitch scope={s} source="bookings" id={b.id} active={b.is_active} />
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

function dafterStatusLabel(status: string): string {
  switch (status) {
    case "in_delivery":
    case "assigned":
      return "جاري التوصيل";
    case "delivered":
      return "تم التسليم";
    case "partially_delivered":
    case "returned_partial":
      return "تم التسليم جزئياً";
    case "returned":
    case "returned_full":
      return "مرتجع";
    case "cancelled":
      return "ملغي";
    default:
      return status;
  }
}

/** Edit + permanent delete, owner/admin only (RLS enforces it too). */
function OpActions({ id, label, onEdit, inline = false }: { id: string; label: string; onEdit: () => void; inline?: boolean }) {
  const s = useScope();
  const del = useDeleteOperation(s);
  const canEdit = s.role === "owner" || s.role === "admin";
  return (
    <div className={cn("flex justify-end gap-1", !inline && "border-t pt-2")}>
      {canEdit && (
        <>
          <Button size="sm" variant="ghost" className="gap-1.5" onClick={onEdit}>
            <Pencil className="size-4" />
            تعديل
          </Button>
          <Confirm
            destructive
            confirmLabel="حذف نهائي"
            title={`حذف ${label} نهائيًا؟`}
            description="سيُحذف السجل وكل بنوده من قاعدة البيانات. لا يمكن التراجع عن هذا."
            onConfirm={() =>
              del.mutate(id, {
                onSuccess: () => toast.success("تم الحذف نهائيًا"),
                onError: (e) => toast.error(`فشل الحذف: ${e.message}`),
              })
            }
            trigger={
              <Button
                size="sm"
                variant="ghost"
                className="gap-1.5 text-destructive hover:text-destructive"
                disabled={del.isPending}
              >
                <Trash2 className="size-4" />
                حذف
              </Button>
            }
          />
        </>
      )}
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

type OrderStatus = Database['public']['Enums']['order_status'];
type EditableOrder = {
  id: string; status: OrderStatus; reference: string | null; total: number | null; currency: string;
  recipient_name: string | null; phone: string | null; shipping_address: string | null; shipping_city: string | null;
  shipping_amount: number | null; notes: string | null;
  order_items: { id: string; item_name: string; quantity: number; unit_price: number | null }[];
};
const str = (n: number | null) => (n == null ? "" : String(n));

function OrderEditor({ o, onClose }: { o: EditableOrder; onClose: () => void }) {
  const s = useScope();
  const save = useUpdateOrder(s);
  const pixel = useFlushPixel(s);
  const [v, setV] = useState({
    status: o.status, reference: o.reference ?? "", total: str(o.total),
    recipient_name: o.recipient_name ?? "", phone: o.phone ?? "", shipping_address: o.shipping_address ?? "",
    shipping_city: o.shipping_city ?? "", shipping: str(o.shipping_amount), notes: o.notes ?? "",
  });
  const [lines, setLines] = useState(o.order_items.map((i) => ({ id: i.id, name: i.item_name, qty: String(i.quantity), price: str(i.unit_price) })));
  const [removed, setRemoved] = useState<string[]>([]);
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });

  const parsed = lines.map((l) => ({ id: l.id, quantity: parseQuantity(l.qty), unit_price: parseAmount(l.price) }));
  const linesBad = parsed.some((l) => l.quantity === "invalid" || l.unit_price === "invalid");
  const shipping = parseAmount(v.shipping);
  const manualTotal = parseAmount(v.total);
  const auto = linesBad || shipping === "invalid" ? null
    : orderTotals(parsed as { quantity: number; unit_price: number | null }[], shipping);
  const invalid = linesBad || shipping === "invalid" || (!auto && manualTotal === "invalid");

  const submit = () => {
    if (invalid) return;
    save.mutate({
      id: o.id, prevStatus: o.status, removedLines: removed,
      lines: parsed as { id: string; quantity: number; unit_price: number | null }[],
      order: {
        status: v.status, reference: v.reference.trim() || null,
        recipient_name: v.recipient_name.trim() || null, phone: v.phone.trim() || null,
        shipping_address: v.shipping_address.trim() || null, shipping_city: v.shipping_city.trim() || null,
        shipping_amount: shipping as number | null, notes: v.notes.trim() || null,
        ...(auto ? { subtotal: auto.subtotal, total: auto.total } : { total: manualTotal as number | null }),
      },
    }, { onSuccess: () => { toast.success("تم حفظ الطلب"); onClose(); if (v.status !== o.status) pixel.mutate(); }, onError: (e) => toast.error(`فشل الحفظ: ${e.message}`) });
  };

  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="الحالة"><StatusSelect value={v.status} onChange={(x) => setV({ ...v, status: x as OrderStatus })} options={ORDER_STATUS} /></Field>
        <Field label="رقم الطلب"><Input dir="ltr" value={v.reference} onChange={set("reference")} /></Field>
      </div>

      {lines.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">المنتجات</p>
          {lines.map((l, idx) => (
            <div key={l.id} className="space-y-2 rounded-lg border p-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm">{l.name}</p>
                {lines.length > 1 && (
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-destructive hover:text-destructive" aria-label={`إزالة ${l.name}`}
                    onClick={() => { setLines(lines.filter((x) => x.id !== l.id)); setRemoved([...removed, l.id]); }}>
                    <X className="size-4" />
                  </Button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Field label="الكمية"><Input dir="ltr" inputMode="numeric" value={l.qty}
                  onChange={(e) => setLines(lines.map((x, j) => (j === idx ? { ...x, qty: e.target.value } : x)))} /></Field>
                <Field label={`سعر القطعة (${o.currency})`}><Input dir="ltr" inputMode="decimal" value={l.price}
                  onChange={(e) => setLines(lines.map((x, j) => (j === idx ? { ...x, price: e.target.value } : x)))} /></Field>
              </div>
            </div>
          ))}
          {linesBad && <p className="text-xs text-destructive">الكمية رقم صحيح من 1 فأكثر، والسعر رقم أكبر من أو يساوي صفر.</p>}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="اسم المستلم"><Input value={v.recipient_name} onChange={set("recipient_name")} /></Field>
        <Field label="الهاتف"><Input dir="ltr" inputMode="tel" value={v.phone} onChange={set("phone")} /></Field>
        <Field label="العنوان"><Input value={v.shipping_address} onChange={set("shipping_address")} /></Field>
        <Field label="المدينة / المحافظة"><Input value={v.shipping_city} onChange={set("shipping_city")} /></Field>
        <Field label={`الشحن (${o.currency})`}><Input dir="ltr" inputMode="decimal" value={v.shipping} onChange={set("shipping")} /></Field>
        {auto ? (
          <Field label={`الإجمالي (${o.currency})`}>
            <p className="rounded-md border bg-muted/50 px-3 py-2 text-sm" dir="ltr">{fmtMoney(auto.total, o.currency)}</p>
          </Field>
        ) : (
          <Field label={`الإجمالي (${o.currency})`}><Input dir="ltr" inputMode="decimal" value={v.total} onChange={set("total")} /></Field>
        )}
      </div>
      {auto && <p className="text-xs text-muted-foreground">الإجمالي يُحسب تلقائيًا: المنتجات {fmtMoney(auto.subtotal, o.currency)} + الشحن.</p>}
      {(shipping === "invalid" || (!auto && manualTotal === "invalid")) && <p className="text-xs text-destructive">اكتب رقمًا صحيحًا أكبر من أو يساوي صفر.</p>}
      <Field label="ملاحظات"><Textarea rows={2} value={v.notes} onChange={set("notes")} /></Field>

      <div className="flex gap-2">
        <Button size="sm" disabled={save.isPending || invalid} onClick={submit}>حفظ</Button>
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
