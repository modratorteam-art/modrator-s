import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { MapPin, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { accountQuery } from '@/lib/account';
import { useScope } from '@/lib/scope';
import { storePoliciesQuery, useStorePolicyActions } from '@/lib/store-policies';
import { defaultShippingFeeInput, regionInput } from '@/core/runtime/store-policies';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Confirm, ErrorState, Field, PageHeader } from '@/components/app/states';

export const Route = createFileRoute('/_authenticated/app/policies')({
  head: () => ({ meta: [
    { title: 'أسعار الشحن — Modrator' },
    { name: 'description', content: 'إدارة مناطق وأسعار الشحن لمحافظات ومناطق متجرك.' },
    { property: 'og:title', content: 'أسعار الشحن — Modrator' },
    { property: 'og:description', content: 'إدارة مناطق وأسعار الشحن لمحافظات ومناطق متجرك.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery);
    if (account.activeWorkspace) await context.queryClient.ensureQueryData(storePoliciesQuery(account.activeWorkspace.id));
  },
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  component: ShippingRegionsPage,
});

function ShippingRegionsPage() {
  const scope = useScope();
  const { data } = useSuspenseQuery(storePoliciesQuery(scope.workspaceId));
  return <ShippingRegionsEditor key={scope.workspaceId} regions={data.regions} defaultShippingFee={data.defaultShippingFee} />;
}

function ShippingRegionsEditor({ regions, defaultShippingFee }: { regions: { id: string; name: string; price: number }[]; defaultShippingFee: number | null }) {
  const scope = useScope();
  const canEdit = scope.role === 'owner' || scope.role === 'admin';
  const [region, setRegion] = useState({ name: '', price: '' });
  const [defaultFee, setDefaultFee] = useState(defaultShippingFee == null ? '' : String(defaultShippingFee));
  const [editing, setEditing] = useState<string | null>(null);
  const { saveRegion, deleteRegion, saveDefaultShippingFee } = useStorePolicyActions(scope.workspaceId);
  const error = (e: Error) => toast.error(e.message);
  const clearRegion = () => { setRegion({ name: '', price: '' }); setEditing(null); };

  return (
    <div className="space-y-6">
      <PageHeader title="أسعار الشحن" />
      <section className="space-y-4 rounded-lg border p-4">
        <h2 className="text-lg font-semibold">سعر الشحن الافتراضي</h2>
        <p className="text-sm text-muted-foreground">يُستخدم لأي عميل لم يحدد محافظة أو لمحافظات غير مسجلة في القائمة أدناه.</p>
        {canEdit ? (
          <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => {
            event.preventDefault();
            const parsed = defaultFee.trim() === '' ? null : Number(defaultFee);
            const checked = defaultShippingFeeInput.safeParse(parsed);
            if (!checked.success) { toast.error(checked.error.issues[0]?.message ?? 'راجع سعر الشحن الافتراضي'); return; }
            saveDefaultShippingFee.mutate(checked.data, { onSuccess: () => toast.success('تم حفظ السعر الافتراضي'), onError: error });
          }}>
            <Field label="سعر الشحن الافتراضي (جنيه)">
              <Input aria-label="سعر الشحن الافتراضي (جنيه)" type="number" inputMode="decimal" min="0" step="0.01" value={defaultFee} onChange={(event) => setDefaultFee(event.target.value)} />
            </Field>
            <Button type="submit" disabled={saveDefaultShippingFee.isPending}>حفظ السعر الافتراضي</Button>
          </form>
        ) : <p className="text-sm">{defaultShippingFee == null ? 'غير محدد' : `${defaultShippingFee.toLocaleString('ar-EG')} جنيه`}</p>}
      </section>
      <section className="space-y-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <MapPin className="size-5 text-primary" />
          المناطق وأسعار الشحن
        </h2>
        {canEdit && (
          <form className="space-y-3" onSubmit={(event) => {
            event.preventDefault();
            if (!region.price.trim()) { toast.error('اكتب سعر الشحن'); return; }
            const parsed = regionInput.safeParse({ name: region.name, price: Number(region.price) });
            if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? 'راجع بيانات المنطقة'); return; }
            saveRegion.mutate(
              { ...(editing ? { id: editing } : {}), region: parsed.data },
              { onSuccess: () => { toast.success(editing ? 'تم تعديل المنطقة' : 'تم إضافة المنطقة'); clearRegion(); }, onError: error },
            );
          }}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="المنطقة أو المحافظة">
                <Input aria-label="المنطقة أو المحافظة" required maxLength={160} value={region.name} onChange={(event) => setRegion((current) => ({ ...current, name: event.target.value }))} />
              </Field>
              <Field label="سعر الشحن (جنيه)">
                <Input aria-label="سعر الشحن (جنيه)" type="number" inputMode="decimal" min="0" step="0.01" required value={region.price} onChange={(event) => setRegion((current) => ({ ...current, price: event.target.value }))} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={saveRegion.isPending}>
                {editing ? <Save className="size-4" /> : <Plus className="size-4" />}
                {editing ? 'حفظ المنطقة' : 'إضافة المنطقة'}
              </Button>
              {editing && <Button variant="ghost" type="button" onClick={clearRegion}>إلغاء</Button>}
            </div>
          </form>
        )}
        {!regions.length ? <p className="py-4 text-sm text-muted-foreground">لا توجد مناطق مسجلة</p> : (
          <div className="divide-y border-y">
            {regions.map((item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0"><p className="break-words font-medium">{item.name}</p><p className="text-sm text-muted-foreground">{item.price.toLocaleString('ar-EG')} جنيه</p></div>
                {canEdit && <div className="flex shrink-0 gap-1">
                  <Button type="button" size="icon" variant="ghost" aria-label={`تعديل ${item.name}`} title={`تعديل ${item.name}`} disabled={saveRegion.isPending} onClick={() => { setEditing(item.id); setRegion({ name: item.name, price: String(item.price) }); }}><Pencil className="size-4" /></Button>
                  <Confirm title={`حذف منطقة ${item.name}؟`} destructive trigger={<Button type="button" size="icon" variant="ghost" aria-label={`حذف ${item.name}`} title={`حذف ${item.name}`} disabled={deleteRegion.isPending}><Trash2 className="size-4 text-destructive" /></Button>} onConfirm={() => deleteRegion.mutate(item.id, { onSuccess: () => { if (editing === item.id) clearRegion(); toast.success('تم حذف المنطقة'); }, onError: error })} />
                </div>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
