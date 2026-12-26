import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActiveSwitch } from "@/components/app/active-switch";
import { useScope } from "@/lib/scope";
import { bookingsQuery, ordersQuery, useDeleteOperation, useUpdateBooking, useUpdateOrder, useUpdateOrderStatus } from "@/lib/operations";
import { orderTotals, parseAmount, parseQuantity } from "@/lib/manual-edit";
import type { Database } from '@/integrations/supabase/types';
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ChevronDown, Pencil, Trash2, X, Printer } from "lucide-react";
import { SYSTEMS } from "@/lib/systems";
import { BOOKING_STATUS, ORDER_STATUS, fmtDate, fmtMoney } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { OrdersCsvBar } from "@/components/app/orders-csv";
import { OrderCopyButton } from "@/components/app/order-copy-button";
import { useFlushPixel } from "@/lib/pixel";
import { LoadingState, ErrorState, EmptyState, PageHeader, Confirm, Field } from "@/components/app/states";
import { cn } from "@/lib/utils";
import { useGenerateInvoicesPdf } from "@/lib/invoices";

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
    <div className="mb-4 flex gap-2 overflow-x-auto pb-1">
      {["all", ...Object.keys(options)].map((k) => (
        <button key={k} onClick={() => set(k)} aria-pressed={value === k}
          className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors ${value === k ? "border-brand bg-brand text-brand-foreground shadow-sm" : "border-brand/25 bg-card text-foreground hover:border-brand/50 hover:bg-brand/5"}`}>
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
      <PageHeader title={t.orders} />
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
  const statusMut = useUpdateOrderStatus(s);
  const pixel = useFlushPixel(s);
  const canEditStatus = s.role === "owner" || s.role === "admin";
  const [f, setF] = useState("all");
  const [printFilter, setPrintFilter] = useState<"all" | "unprinted" | "printed">("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const printPdf = useGenerateInvoicesPdf(s);
  const [editing, setEditing] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const list = ((data ?? []).filter((o) => (f === "all" || o.status === f) && (printFilter === "all" || (printFilter === "printed" ? !!o.printed_at : !o.printed_at)))) as Array<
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
      {data && <div className="flex flex-wrap items-center gap-2"><OrdersCsvBar orders={data} /><Button size="sm" className="gap-1.5" disabled={printPdf.isPending} onClick={() => { const ids = selectedIds.size ? [...selectedIds] : list.map((o) => o.id); if (!ids.length) { toast.error("لا توجد طلبات للطباعة"); return; } toast.info("جارٍ إنشاء ملف PDF..."); printPdf.mutate(ids, { onSuccess: () => { toast.success("تم إنشاء ملف PDF وتحديث حالة الطباعة"); setSelectedIds(new Set()); }, onError: (e) => toast.error(`فشل إنشاء PDF: ${e.message}`) }); }}><Printer className="size-4" />طباعة الفواتير (PDF)</Button><Button size="sm" variant="outline" onClick={() => setSelectedIds(new Set(list.map((o) => o.id)))}>تحديد الظاهر</Button><Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>إلغاء التحديد</Button></div>}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="shrink-0 text-xs font-semibold text-muted-foreground">حالة الطلب:</span>
        <Select value={f} onValueChange={setF}>
          <SelectTrigger className="h-9 w-full max-w-[220px] rounded-xl border-brand/25 bg-card text-xs font-semibold text-foreground" aria-label="تصفية حسب حالة الطلب">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">الكل</SelectItem>
            {Object.entries(ORDER_STATUS).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Filter value={printFilter} set={(v) => setPrintFilter(v as "all" | "unprinted" | "printed")} options={{ unprinted: "غير مطبوعة", printed: "تمت طباعتها" }} />
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : list.length === 0 ? <EmptyState title="لا توجد طلبات" /> : (
        <div className="space-y-5 sm:space-y-6">
          {list.map((o) => {
            if (editing === o.id) return <OrderEditor key={o.id} o={o} onClose={() => setEditing(null)} />;
            const firstItem = o.order_items[0];
            const productLabel = firstItem
              ? `${firstItem.item_name}${o.order_items.length > 1 ? ` (+${o.order_items.length - 1})` : ""}`
              : "—";
            const qtyTotal = o.order_items.length > 0
              ? o.order_items.reduce((sum, i) => sum + i.quantity, 0)
              : null;
            const expanded = open.has(o.id);
            const orderCode = `#${o.reference ?? o.id.slice(0, 6)}`;
            return (
              <article key={o.id} className="overflow-hidden rounded-[24px] border border-brand/15 bg-order-card shadow-[var(--shadow-card-value)] transition-shadow hover:shadow-[var(--shadow-soft-value)]">
                <div className="flex min-w-0 flex-nowrap items-center gap-1.5 px-3 pt-4 sm:px-5 sm:pt-5" dir="ltr">
                  <input
                    className="shrink-0"
                    type="checkbox"
                    aria-label="تحديد الطلب للطباعة"
                    checked={selectedIds.has(o.id)}
                    onChange={() =>
                      setSelectedIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(o.id)) next.delete(o.id);
                        else next.add(o.id);
                        return next;
                      })
                    }
                  />
                  <div className="shrink-0">
                    <OrderCopyButton order={o} />
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-8 shrink-0"
                    aria-label="طباعة البوليصة"
                    title="طباعة البوليصة"
                    onClick={() =>
                      printPdf.mutate([o.id], {
                        onSuccess: () => toast.success("تمت إعادة الطباعة"),
                        onError: (e) => toast.error(e.message),
                      })
                    }
                  >
                    <Printer className="size-4" />
                  </Button>
                  {o.printed_at && (
                    <Badge
                      variant="secondary"
                      className="shrink-0 gap-1 whitespace-nowrap px-1.5 py-0.5 text-[10px]"
                      title={`${fmtDate(o.printed_at)} · ${o.print_count ?? 0} مرة`}
                    >
                      <Printer className="size-3 shrink-0" />
                      <span>تمت الطباعة</span>
                    </Badge>
                  )}
                  <button
                    type="button"
                    onClick={() => copyTextOnClick(orderCode)}
                    aria-label="نسخ رقم الطلب"
                    className="min-w-0 max-w-[84px] shrink cursor-pointer truncate rounded-xl border border-brand/15 bg-brand/5 px-2 py-1 text-xs font-bold text-brand"
                    dir="ltr"
                  >
                    {orderCode}
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-3 p-4 text-right">
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-medium text-muted-foreground">اسم العميل</span>
                    <span className="block truncate text-[13px] font-bold text-foreground">{o.recipient_name ?? o.customers?.name ?? "—"}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-medium text-muted-foreground">رقم العميل</span>
                    <button type="button" onClick={() => copyTextOnClick(o.phone)} aria-label="نسخ رقم هاتف العميل" className="block max-w-full cursor-pointer truncate border-0 bg-transparent p-0 text-right text-[13px] font-bold text-foreground hover:text-brand" dir="ltr">{o.phone ?? "—"}</button>
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-medium text-muted-foreground">المحافظة</span>
                    <span className="block truncate text-[13px] font-bold text-foreground">{o.shipping_city ?? "—"}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-medium text-muted-foreground">اسم المنتج</span>
                    <span className="block truncate text-[13px] font-bold text-foreground">{productLabel}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-medium text-muted-foreground">عدد القطع</span>
                    <span className="block truncate text-right text-[13px] font-bold text-foreground" dir="ltr">{qtyTotal != null ? qtyTotal : "—"}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-medium text-muted-foreground">الإجمالي</span>
                    <span className="block truncate text-right text-[13px] font-bold text-brand" dir="ltr">{fmtMoney(o.total, o.currency)}</span>
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-bold text-brand">حالة الطلب</span>
                    <Select
                      value={o.status}
                      onValueChange={(val) => {
                        if (val === o.status) return;
                        statusMut.mutate(
                          { id: o.id, prevStatus: o.status, status: val as OrderStatus },
                          {
                            onSuccess: () => { toast.success("تم تحديث الحالة"); pixel.mutate(); },
                            onError: (e) => toast.error(`فشل التحديث: ${e.message}`),
                          },
                        );
                      }}
                    >
                      <SelectTrigger className="h-9 w-full min-w-0 overflow-hidden rounded-xl border-brand/25 bg-background/80 px-2 text-xs font-bold text-foreground" disabled={!canEditStatus || statusMut.isPending}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>{Object.entries(ORDER_STATUS).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                    </Select>
                    {o.dafter_status && <span className="mt-1 block truncate text-[10px] text-muted-foreground">Dafter: {dafterStatusLabel(o.dafter_status)}</span>}
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-bold text-turquoise">حالة الإرسال</span>
                    <span className={cn("block truncate text-[13px] font-bold", o.last_sync_status ? o.last_sync_status.endsWith("failed") ? "text-destructive" : "text-brand" : "text-muted-foreground")}>{o.last_sync_status ? syncStatusLabel(o.last_sync_status) : "—"}</span>
                    {o.last_sync_status && <span className="block truncate text-[10px] text-muted-foreground">{o.last_sync_app ?? "Dafter"}{o.last_sync_at ? ` · ${fmtDate(o.last_sync_at)}` : ""}</span>}
                  </div>
                  <div className="min-w-0">
                    <span className="mb-1 block truncate text-[10px] font-medium text-muted-foreground">تاريخ الطلب</span>
                    <span className="block truncate text-[13px] font-bold text-foreground">{fmtDate(o.created_at)}</span>
                  </div>
                </div>

                <div className="px-4 pb-4 sm:px-5 sm:pb-5">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => toggle(o.id)}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-brand/15 bg-background/75 px-3 py-2.5 text-xs font-semibold text-foreground transition-colors hover:border-brand/30 hover:bg-background"
                  >
                    <span>{expanded ? "إخفاء التفاصيل" : "عرض التفاصيل"}</span>
                    <ChevronDown className={cn("size-3.5 text-muted-foreground transition-transform duration-200", expanded && "rotate-180")} />
                  </button>
                </div>

                {expanded && (
                  <div className="divide-y divide-order-card-border/70 border-t border-order-card-border/70 bg-background/45 px-4 py-1 sm:px-5">
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">كود الطلب</span><span className="min-w-0 break-words text-left font-semibold text-foreground" dir="ltr">{orderCode}</span></div>
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">تاريخ الطلب</span><span className="min-w-0 break-words text-left font-semibold text-foreground">{fmtDate(o.created_at)}</span></div>
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">المنطقة / العنوان</span><span className="min-w-0 break-words text-left font-semibold text-foreground">{o.shipping_address ?? "—"}</span></div>
                    {o.customers && <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">ملف العميل</span><Link to="/app/customers/$id" params={{ id: o.customers.id }} className="min-w-0 break-words text-left font-semibold text-link">عرض الملف</Link></div>}
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">إجمالي المنتجات</span><span className="min-w-0 break-words text-left font-semibold text-foreground" dir="ltr">{o.subtotal != null ? fmtMoney(o.subtotal, o.currency) : "—"}</span></div>
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">تكلفة الشحن</span><span className="min-w-0 break-words text-left font-semibold text-foreground" dir="ltr">{o.shipping_amount != null ? fmtMoney(o.shipping_amount, o.currency) : "—"}</span></div>
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">الإجمالي الكلي</span><span className="min-w-0 break-words text-left font-semibold text-brand" dir="ltr">{fmtMoney(o.total, o.currency)}</span></div>
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">حالة الطباعة</span><span className="min-w-0 break-words text-left font-semibold text-foreground">{o.printed_at ? `تمت الطباعة (${o.print_count ?? 0} مرة)` : "غير مطبوعة"}</span></div>
                    {o.printed_at && <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">آخر طباعة</span><span className="min-w-0 break-words text-left font-semibold text-foreground">{fmtDate(o.printed_at)}</span></div>}
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">الحالة التشغيلية</span><span className="min-w-0 break-words text-left font-semibold text-foreground">{ORDER_STATUS[o.status] ?? o.status}</span></div>
                    <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">حالة الإرسال</span><span className={cn("min-w-0 break-words text-left font-semibold", o.last_sync_status ? o.last_sync_status.endsWith("failed") ? "text-destructive" : "text-brand" : "text-muted-foreground")}>{o.last_sync_status ? syncStatusLabel(o.last_sync_status) : "—"}</span></div>
                    {o.last_sync_status && <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">التطبيق / الوقت</span><span className="min-w-0 break-words text-left font-semibold text-foreground">{o.last_sync_app ?? "Dafter"}{o.last_sync_at ? ` · ${fmtDate(o.last_sync_at)}` : ""}</span></div>}
                    {o.last_sync_status?.endsWith("failed") && o.last_sync_error && <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">سبب الفشل</span><span className="min-w-0 break-words text-left font-semibold text-destructive">{o.last_sync_error}</span></div>}
                    {o.collected_amount != null && o.dafter_status && <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">المبلغ المحصل من Dafter</span><span className="min-w-0 break-words text-left font-semibold text-foreground" dir="ltr">{fmtMoney(o.collected_amount, o.currency)}</span></div>}
                    {o.notes && <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">الملاحظات</span><span className="min-w-0 break-words text-left font-semibold text-foreground">{o.notes}</span></div>}
                    {o.order_items.length > 0 && <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">بنود المنتجات</span><ul className="min-w-0 space-y-1 text-left font-semibold text-foreground">{o.order_items.map((i) => <li key={i.id} className="break-words">{i.item_name} × {i.quantity}{i.unit_price != null ? ` · ${fmtMoney(i.unit_price, o.currency)}` : ""}</li>)}</ul></div>}
                    {o.status_source && <div className="flex items-start justify-between gap-3 py-2.5 text-xs"><span className="shrink-0 text-muted-foreground">مصدر تحديث الحالة</span><span className="min-w-0 break-words text-left font-semibold text-foreground">{sourceLabel(o.status_source)}{o.status_updated_at ? ` · ${fmtDate(o.status_updated_at)}` : ""}</span></div>}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-order-card-border/70 py-4">
                      <ActiveSwitch scope={s} source="orders" id={o.id} active={o.is_active} />
                      <OpActions inline id={o.id} label={`الطلب ${o.reference ?? ""}`.trim()} onEdit={() => setEditing(o.id)} />
                    </div>
                  </div>
                )}
              </article>
            );
          })}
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
              <OpActions id={b.id} label="الحجز" onEdit={() => setEditing(b.id)} />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function copyTextOnClick(value: string | null | undefined) {
  if (!value || !navigator.clipboard?.writeText) return;
  void navigator.clipboard.writeText(value).catch(() => {});
}

const sourceLabel = (src: string) => (src === "manual" ? "تعديل يدوي" : src === "conversation" ? "المحادثة" : src);

function dafterStatusLabel(status: string): string {
  switch (status) {
    case "new":
    case "pending":
      return "جديد";
    case "confirmed":
      return "مؤكد";
    case "review":
      return "قيد المراجعة";
    case "postponed":
    case "deferred":
      return "مؤجل";
    case "received":
      return "جاري التوصيل";
    case "partially_returned":
      return "مرتجع جزئي";
    case "redispatch":
      return "إعادة التشغيل";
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
