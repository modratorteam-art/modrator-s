import { useCustomFields } from "@/components/app/dynamic-fields";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import {
  customerQuery,
  useAddChannel,
  useDeleteChannel,
  useDeleteCustomer,
  useSaveCustomer,
  type ChannelKind,
} from "@/lib/crm";
import { useCreateOrderFromConversation } from "@/lib/customer-conversation-order";
import { SYSTEMS } from "@/lib/systems";
import {
  BOOKING_STATUS,
  CHANNEL,
  CONV_STATUS,
  ORDER_STATUS,
  fmtDate,
  fmtMoney,
} from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { LoadingState, ErrorState, EmptyState, Confirm, Field } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/customers/$id")({
  head: () => ({
    meta: [
      { title: "ملف العميل — Modrator" },
      { name: "description", content: "بيانات العميل ومحادثاته" },
      { property: "og:title", content: "ملف العميل — Modrator" },
      { property: "og:description", content: "بيانات العميل ومحادثاته" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CustomerPage,
});

type Op = {
  id: string;
  status: string;
  created_at: string;
  reference?: string | null;
  total?: number | null;
  currency?: string;
  scheduled_at?: string | null;
  catalog_items?: { name: string } | null;
};
type ExistingOrder = {
  id: string;
  reference?: string | null;
  status: string;
  total?: number | null;
  currency?: string | null;
  createdAt: string;
  matchReason: string;
};

function CustomerPage() {
  const { id } = Route.useParams();
  const s = useScope();
  const terms = SYSTEMS[s.system].terms;
  const { data, isLoading, error, refetch } = useQuery(customerQuery(s, id));
  const save = useSaveCustomer(s);
  const addCh = useAddChannel(s, id);
  const delCh = useDeleteChannel(s, id);
  const delCustomer = useDeleteCustomer(s);
  const createOrder = useCreateOrderFromConversation(s, id);
  const navigate = useNavigate();
  const canDelete = s.role === "owner" || s.role === "admin";
  const [v, setV] = useState({ name: "", phone: "", email: "", notes: "" });
  const [ch, setCh] = useState<{ channel: ChannelKind; handle: string }>({
    channel: "whatsapp",
    handle: "",
  });
  const [duplicateOrder, setDuplicateOrder] = useState<ExistingOrder | null>(null);
  const c = data?.customer;
  const cf = useCustomFields("customer", id);
  useEffect(() => {
    if (c) setV({ name: c.name, phone: c.phone ?? "", email: c.email ?? "", notes: c.notes ?? "" });
  }, [c]);

  if (isLoading) return <LoadingState />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (!c)
    return (
      <EmptyState
        title="العميل غير موجود في هذا النظام"
        action={
          <Link to="/app/customers" className="text-link">
            العودة للعملاء
          </Link>
        }
      />
    );

  const err = (e: Error) => toast.error(`فشل الحفظ: ${e.message}`);
  const ops = data.operations as Op[];
  const reason = (value: string) =>
    ({ conversation: "محادثة العميل", customer: "نفس العميل", phone: "نفس رقم الهاتف" })[value] ??
    value;

  const submitOrder = (allowDuplicate: boolean) => {
    createOrder.mutate(
      { allowDuplicate },
      {
        onSuccess: (result) => {
          if (result.status === "created") {
            setDuplicateOrder(null);
            toast.success(result.summaryMessage);
            refetch();
          } else {
            setDuplicateOrder(result.existingOrder);
          }
        },
        onError: (e) => toast.error(e.message),
      },
    );
  };

  return (
    <div className="space-y-4">
      <Link to="/app/customers" className="text-sm text-link">
        ← العملاء
      </Link>
      <Card className="space-y-3 p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-bold">{c.name}</h1>
            {c.status === "archived" && <Badge variant="secondary">مؤرشف</Badge>}
          </div>
          {canDelete && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={createOrder.isPending}
              onClick={() => submitOrder(false)}
            >
              {createOrder.isPending ? "جاري الإنشاء..." : "إنشاء طلب"}
            </Button>
          )}
        </div>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(
              {
                id,
                input: {
                  name: v.name.trim(),
                  phone: v.phone || null,
                  email: v.email || null,
                  notes: v.notes || null,
                },
              },
              {
                onSuccess: async () => {
                  try {
                    await cf.persist(id);
                  } catch (er) {
                    err(er as Error);
                    return;
                  }
                  toast.success("تم حفظ بيانات العميل");
                  refetch();
                },
                onError: err,
              },
            );
          }}
        >
          <Field label="الاسم">
            <Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="الهاتف">
              <Input
                dir="ltr"
                value={v.phone}
                onChange={(e) => setV({ ...v, phone: e.target.value })}
              />
            </Field>
            <Field label="البريد">
              <Input
                dir="ltr"
                value={v.email}
                onChange={(e) => setV({ ...v, email: e.target.value })}
              />
            </Field>
          </div>
          <Field label="ملاحظات">
            <Textarea value={v.notes} onChange={(e) => setV({ ...v, notes: e.target.value })} />
          </Field>
          {cf.inputs}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={save.isPending || !v.name.trim()}>
              حفظ
            </Button>
            <Confirm
              trigger={
                <Button type="button" size="sm" variant="outline">
                  {c.status === "archived" ? "إلغاء الأرشفة" : "أرشفة"}
                </Button>
              }
              title={c.status === "archived" ? "إلغاء أرشفة العميل؟" : "أرشفة العميل؟"}
              onConfirm={() =>
                save.mutate(
                  { id, input: { status: c.status === "archived" ? "active" : "archived" } },
                  {
                    onSuccess: () => {
                      toast.success("تم تحديث الحالة");
                      refetch();
                    },
                    onError: err,
                  },
                )
              }
            />
            {canDelete && (
              <Confirm
                destructive
                confirmLabel="حذف نهائي"
                trigger={
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={delCustomer.isPending}
                  >
                    حذف العميل
                  </Button>
                }
                title="حذف العميل نهائيًا؟"
                description="سيُحذف العميل وكل قنوات تواصله من قاعدة البيانات. تبقى محادثاته وطلباته لكن دون ربطها به. لا يمكن التراجع عن هذا."
                onConfirm={() =>
                  delCustomer.mutate(id, {
                    onSuccess: () => {
                      toast.success("تم حذف العميل نهائيًا");
                      navigate({ to: "/app/customers" });
                    },
                    onError: (e) => toast.error(`فشل الحذف: ${e.message}`),
                  })
                }
              />
            )}
          </div>
        </form>
      </Card>

      <Dialog
        open={duplicateOrder !== null}
        onOpenChange={(open) => {
          if (!open) setDuplicateOrder(null);
        }}
      >
        <DialogContent dir="rtl">
          <DialogHeader>
            <DialogTitle>يوجد طلب سابق لهذا العميل</DialogTitle>
          </DialogHeader>
          {duplicateOrder && (
            <div className="space-y-2 text-sm">
              <p>
                <span className="text-muted-foreground">المرجع:</span>{" "}
                {duplicateOrder.reference ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">الحالة:</span>{" "}
                {ORDER_STATUS[duplicateOrder.status] ?? duplicateOrder.status}
              </p>
              <p>
                <span className="text-muted-foreground">الإجمالي:</span>{" "}
                {fmtMoney(duplicateOrder.total, duplicateOrder.currency ?? undefined)}
              </p>
              <p>
                <span className="text-muted-foreground">التاريخ:</span>{" "}
                {fmtDate(duplicateOrder.createdAt)}
              </p>
              <p>
                <span className="text-muted-foreground">سبب التطابق:</span>{" "}
                {reason(duplicateOrder.matchReason)}
              </p>
            </div>
          )}
          <DialogFooter className="flex-row-reverse gap-2 sm:justify-start">
            <Button type="button" variant="outline" onClick={() => setDuplicateOrder(null)}>
              إلغاء
            </Button>
            <Button
              type="button"
              disabled={createOrder.isPending}
              onClick={() => submitOrder(true)}
            >
              {createOrder.isPending ? "جاري الإنشاء..." : "إنشاء طلب جديد رغم ذلك"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Card className="space-y-3 p-4 shadow-sm">
        <h2 className="font-semibold">قنوات التواصل</h2>
        {(data.channels ?? []).length === 0 && (
          <p className="text-sm text-muted-foreground">لا توجد قنوات مسجلة.</p>
        )}
        {(data.channels ?? []).map((x) => (
          <div key={x.id} className="flex items-center justify-between text-sm">
            <span>
              {CHANNEL[x.channel]} · <span dir="ltr">{x.handle}</span>
            </span>
            <Confirm
              destructive
              confirmLabel="حذف"
              trigger={
                <Button size="sm" variant="ghost">
                  حذف
                </Button>
              }
              title="حذف القناة؟"
              onConfirm={() =>
                delCh.mutate(x.id, { onSuccess: () => toast.success("تم الحذف"), onError: err })
              }
            />
          </div>
        ))}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            addCh.mutate(
              { channel: ch.channel, handle: ch.handle.trim() },
              {
                onSuccess: () => {
                  toast.success("تمت إضافة القناة");
                  setCh({ ...ch, handle: "" });
                },
                onError: err,
              },
            );
          }}
        >
          <Select
            value={ch.channel}
            onValueChange={(x) => setCh({ ...ch, channel: x as ChannelKind })}
          >
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(["whatsapp", "messenger", "other"] as const).map((k) => (
                <SelectItem key={k} value={k}>
                  {CHANNEL[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            dir="ltr"
            placeholder="المعرّف أو الرقم"
            value={ch.handle}
            onChange={(e) => setCh({ ...ch, handle: e.target.value })}
          />
          <Button type="submit" size="sm" disabled={!ch.handle.trim() || addCh.isPending}>
            إضافة
          </Button>
        </form>
      </Card>

      <Card className="space-y-2 p-4 shadow-sm">
        <h2 className="font-semibold">سجل المحادثات</h2>
        {(data.conversations ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">لا توجد محادثات.</p>
        ) : (
          (data.conversations ?? []).map((x) => (
            <Link
              key={x.id}
              to="/app/conversations/$id"
              params={{ id: x.id }}
              className="flex justify-between text-sm hover:text-link"
            >
              <span>
                {x.subject ?? "بدون موضوع"} · {CHANNEL[x.channel]}
              </span>
              <span className="text-muted-foreground">{CONV_STATUS[x.status]}</span>
            </Link>
          ))
        )}
      </Card>

      <Card className="space-y-2 p-4 shadow-sm">
        <h2 className="font-semibold">{terms.orders}</h2>
        {ops.length === 0 ? (
          <p className="text-sm text-muted-foreground">لا توجد {terms.orders}.</p>
        ) : (
          ops.map((o) => (
            <div key={o.id} className="flex justify-between text-sm">
              {s.system === "ecommerce" ? (
                <span>
                  {o.reference ?? "—"} · {fmtMoney(o.total, o.currency)}
                </span>
              ) : (
                <span>
                  {o.catalog_items?.name ?? "—"} · {fmtDate(o.scheduled_at)}
                </span>
              )}
              <span className="text-muted-foreground">
                {(s.system === "ecommerce" ? ORDER_STATUS : BOOKING_STATUS)[o.status]}
              </span>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
