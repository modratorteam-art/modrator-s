import { createFileRoute } from '@tanstack/react-router';
import { useSuspenseQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { MapPin, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { accountQuery } from '@/lib/account';
import { useScope } from '@/lib/scope';
import { storePoliciesQuery, useStorePolicyActions } from '@/lib/store-policies';
import { POLICY_FIELDS, regionInput, type Policies } from '@/core/runtime/store-policies';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Confirm, ErrorState, Field, PageHeader } from '@/components/app/states';

export const Route = createFileRoute('/_authenticated/app/policies')({
  head: () => ({ meta: [
    { title: 'السياسات والشحن — Modrator' }, { name: 'description', content: 'سياسات الشحن والتوصيل والاستبدال والمرتجع والمعاينة وأسعار المناطق لحسابك.' },
    { property: 'og:title', content: 'السياسات والشحن — Modrator' }, { property: 'og:description', content: 'إدارة السياسات المكتوبة وأسعار الشحن لكل منطقة.' },
    { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery);
    if (account.activeWorkspace) await context.queryClient.ensureQueryData(storePoliciesQuery(account.activeWorkspace.id));
  },
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  component: PoliciesPage,
});
function PoliciesPage() {
  const s = useScope();
  const { data } = useSuspenseQuery(storePoliciesQuery(s.workspaceId));
  return <PoliciesEditor key={s.workspaceId} initial={data.policies} regions={data.regions} />;
}
function PoliciesEditor({ initial, regions }: { initial: Policies; regions: { id: string; name: string; price: number }[] }) {
  const s = useScope();
  const canEdit = s.role === 'owner' || s.role === 'admin';
  const [policies, setPolicies] = useState<Policies>(initial);
  const [region, setRegion] = useState({ name: '', price: '' });
  const [editing, setEditing] = useState<string | null>(null);
  const { savePolicies, saveRegion, deleteRegion } = useStorePolicyActions(s.workspaceId);
  useEffect(() => { setPolicies(initial); }, [initial]);
  const error = (e: Error) => toast.error(e.message);
  const clearRegion = () => { setRegion({ name: '', price: '' }); setEditing(null); };
  return <div className="space-y-8">
    <PageHeader title="السياسات والشحن" />
    <form className="space-y-5" onSubmit={e => { e.preventDefault(); savePolicies.mutate(policies, { onSuccess: () => toast.success('تم حفظ السياسات'), onError: error }); }}>
      {POLICY_FIELDS.map(([key, label]) => <Field key={key} label={label}><Textarea aria-label={label} value={policies[key]} disabled={!canEdit} maxLength={12000} className="min-h-28 resize-y bg-card" onChange={e => setPolicies(p => ({ ...p, [key]: e.target.value }))} /></Field>)}
      {canEdit && <Button type="submit" disabled={savePolicies.isPending}><Save className="size-4" />حفظ السياسات</Button>}
    </form>
    <section className="space-y-4 border-t pt-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><MapPin className="size-5 text-primary" />المناطق وأسعار الشحن</h2>
      {canEdit && <form className="space-y-3" onSubmit={e => {
        e.preventDefault();
        if (!region.price.trim()) { toast.error('اكتب سعر الشحن'); return; }
        const parsed = regionInput.safeParse({ name: region.name, price: Number(region.price) });
        if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? 'راجع بيانات المنطقة'); return; }
        saveRegion.mutate({ ...(editing ? { id: editing } : {}), region: parsed.data }, { onSuccess: () => { toast.success(editing ? 'تم تعديل المنطقة' : 'تم إضافة المنطقة'); clearRegion(); }, onError: error });
      }}>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="المنطقة أو المحافظة"><Input aria-label="المنطقة أو المحافظة" required maxLength={160} value={region.name} onChange={e => setRegion(r => ({ ...r, name: e.target.value }))} /></Field>
          <Field label="سعر الشحن (جنيه)"><Input aria-label="سعر الشحن (جنيه)" type="number" inputMode="decimal" min="0" step="0.01" required value={region.price} onChange={e => setRegion(r => ({ ...r, price: e.target.value }))} /></Field>
        </div>
        <div className="flex flex-wrap gap-2"><Button type="submit" disabled={saveRegion.isPending}>{editing ? <Save className="size-4" /> : <Plus className="size-4" />}{editing ? 'حفظ المنطقة' : 'إضافة المنطقة'}</Button>{editing && <Button variant="ghost" type="button" onClick={clearRegion}>إلغاء</Button>}</div>
      </form>}
      {!regions.length ? <p className="py-4 text-sm text-muted-foreground">لا توجد مناطق مسجلة</p> : <div className="divide-y border-y">
        {regions.map(r => <div key={r.id} className="flex items-center justify-between gap-3 py-3">
          <div className="min-w-0"><p className="break-words font-medium">{r.name}</p><p className="text-sm text-muted-foreground">{r.price.toLocaleString('ar-EG')} جنيه</p></div>
          {canEdit && <div className="flex shrink-0 gap-1">
            <Button type="button" size="icon" variant="ghost" aria-label={`تعديل ${r.name}`} title={`تعديل ${r.name}`} disabled={saveRegion.isPending} onClick={() => { setEditing(r.id); setRegion({ name: r.name, price: String(r.price) }); }}><Pencil className="size-4" /></Button>
            <Confirm title={`حذف منطقة ${r.name}؟`} destructive trigger={<Button type="button" size="icon" variant="ghost" aria-label={`حذف ${r.name}`} title={`حذف ${r.name}`} disabled={deleteRegion.isPending}><Trash2 className="size-4 text-destructive" /></Button>} onConfirm={() => deleteRegion.mutate(r.id, { onSuccess: () => { if (editing === r.id) clearRegion(); toast.success('تم حذف المنطقة'); }, onError: error })} />
          </div>}
        </div>)}
      </div>}
    </section>
  </div>;
}
