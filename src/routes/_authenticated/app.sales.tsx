import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pencil, Plus, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { accountQuery } from "@/lib/account";
import { useScope } from "@/lib/scope";
import { salesOffersQuery, useSalesOfferActions, type SalesOffer } from "@/lib/sales-offers";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Confirm, ErrorState, Field, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/sales")({
  head: () => ({
    meta: [
      { title: "عروض السيلز — Modrator" },
      { name: "description", content: "إدارة العروض والخصومات التي يمكن تقديمها للعملاء." },
    ],
  }),
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery);
    if (account.activeWorkspace)
      await context.queryClient.ensureQueryData(salesOffersQuery(account.activeWorkspace.id));
  },
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  component: SalesPage,
});

function SalesPage() {
  const scope = useScope();
  const { data } = useSuspenseQuery(salesOffersQuery(scope.workspaceId));
  return <SalesEditor key={scope.workspaceId} offers={data as SalesOffer[]} />;
}

function SalesEditor({ offers }: { offers: SalesOffer[] }) {
  const scope = useScope();
  const canEdit = scope.role === "owner" || scope.role === "admin";
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ title: "", details: "", discountPercent: "", active: true });
  const { save, remove } = useSalesOfferActions(scope.workspaceId);
  const clear = () => {
    setEditing(null);
    setForm({ title: "", details: "", discountPercent: "", active: true });
  };
  useEffect(() => {
    if (editing && !offers.some((o) => o.id === editing)) clear();
  }, [offers, editing]);
  const error = (e: Error) => toast.error(e.message);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const pct = form.discountPercent.trim() ? Number(form.discountPercent) : null;
    if (pct !== null && (!Number.isFinite(pct) || pct <= 0 || pct > 90)) {
      toast.error("نسبة الخصم يجب أن تكون من 1 إلى 90%");
      return;
    }
    save.mutate(
      {
        ...(editing ? { id: editing } : {}),
        title: form.title,
        details: form.details,
        discountPercent: pct,
        active: form.active,
      },
      {
        onSuccess: () => {
          toast.success(editing ? "تم تعديل العرض" : "تم إضافة العرض");
          clear();
        },
        onError: error,
      },
    );
  };
  const edit = (o: SalesOffer) =>
    setForm({
      title: o.title,
      details: o.details,
      discountPercent: o.discount_percent == null ? "" : String(o.discount_percent),
      active: o.active,
    });
  return (
    <div className="space-y-8">
      <PageHeader title="عروض السيلز" />
      <p className="text-sm text-muted-foreground">
        العروض النشطة فقط يمكن أن تظهر للعميل أثناء مسار الاحتفاظ بالطلب.
      </p>
      {canEdit && (
        <form className="space-y-4 rounded-xl border bg-card p-4" onSubmit={submit}>
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            {editing ? <Pencil className="size-5" /> : <Plus className="size-5" />}
            {editing ? "تعديل عرض" : "إضافة عرض"}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="عنوان العرض">
              <Input
                required
                minLength={2}
                maxLength={120}
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              />
            </Field>
            <Field label="نسبة الخصم (%)">
              <Input
                type="number"
                min="1"
                max="90"
                step="0.01"
                value={form.discountPercent}
                onChange={(e) => setForm((f) => ({ ...f, discountPercent: e.target.value }))}
              />
            </Field>
          </div>
          <Field label="تفاصيل العرض">
            <Textarea
              maxLength={2000}
              value={form.details}
              onChange={(e) => setForm((f) => ({ ...f, details: e.target.value }))}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => setForm((f) => ({ ...f, active: e.target.checked }))}
            />
            العرض نشط
          </label>
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>
              <Save className="size-4" />
              {editing ? "حفظ التعديل" : "إضافة العرض"}
            </Button>
            {editing && (
              <Button type="button" variant="ghost" onClick={clear}>
                إلغاء
              </Button>
            )}
          </div>
        </form>
      )}
      <section className="space-y-3">
        <h2 className="text-lg font-semibold">العروض الحالية</h2>
        {!offers.length ? (
          <p className="py-4 text-sm text-muted-foreground">لا توجد عروض مسجلة.</p>
        ) : (
          <div className="divide-y border-y">
            {offers.map((o) => (
              <div key={o.id} className="flex items-start justify-between gap-3 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium">{o.title}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${o.active ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"}`}
                    >
                      {o.active ? "نشط" : "متوقف"}
                    </span>
                    {o.discount_percent != null && (
                      <span className="text-sm text-primary">خصم {o.discount_percent}%</span>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-muted-foreground">
                    {o.details || "بدون تفاصيل"}
                  </p>
                </div>
                {canEdit && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`تعديل ${o.title}`}
                      onClick={() => {
                        setEditing(o.id);
                        edit(o);
                      }}
                    >
                      <Pencil className="size-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={o.active ? `إيقاف ${o.title}` : `تفعيل ${o.title}`}
                      disabled={save.isPending}
                      onClick={() =>
                        save.mutate(
                          {
                            id: o.id,
                            title: o.title,
                            details: o.details,
                            discountPercent: o.discount_percent,
                            active: !o.active,
                          },
                          { onError: error },
                        )
                      }
                    >
                      {o.active ? "إيقاف" : "تفعيل"}
                    </Button>
                    <Confirm
                      title={`حذف عرض ${o.title}؟`}
                      destructive
                      trigger={
                        <Button size="icon" variant="ghost" aria-label={`حذف ${o.title}`}>
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      }
                      onConfirm={() =>
                        remove.mutate(o.id, {
                          onError: error,
                          onSuccess: () => toast.success("تم حذف العرض"),
                        })
                      }
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
