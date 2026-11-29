import { useState } from 'react';
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { Plus, Pencil, Trash2, MessageSquare, ShieldCheck, User, Package, Truck, MessagesSquare, Hash, NotebookPen } from 'lucide-react';
import { toast } from 'sonner';
import { useScope } from '@/lib/scope';
import { engine2SourcesQuery } from '@/lib/engine2-sources';
import { saveGuidance2, saveReplyCondition, deleteEngine2Source } from '@/lib/engine2-sources.functions';
import { useEngine2Live } from '@/lib/engine2';
import { catalogListQuery } from '@/lib/catalog';
import { conditionCategories } from '@/core/engine2/sources';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { FullScreenForm, FormSection, useFormSections } from '@/components/app/form-shell';
import { PageHeader, Confirm } from '@/components/app/states';
import { GuidanceMediaEditor, GuidanceMediaList } from '@/components/app/guidance-media-editor';
import { parseAttachments, type Attachment } from '@/core/media';

const categoryNames: Record<string, string> = { customer: 'العميل', product: 'المنتج', order: 'الطلب', conversation: 'حالة المحادثة', told: 'ما قيل للعميل', quantity: 'الكمية' };
const conditionGroups = [
  { key: 'customer', title: 'ضوابط العميل', icon: User }, { key: 'product', title: 'ضوابط المنتج', icon: Package },
  { key: 'order', title: 'ضوابط الطلب والشحن', icon: Truck }, { key: 'conversation', title: 'حالة المحادثة', icon: MessagesSquare },
  { key: 'quantity', title: 'الكميات', icon: Hash }, { key: 'told', title: 'سياق الحوار', icon: NotebookPen },
] as const;
const hasMedia = (e: Editor) => e.attachments.length + e.trigger_attachments.length + e.reply_attachments.length + e.action_attachments.length > 0;
type Editor = { id?: string; item_id: string | null; customer_trigger: string; reply_text: string; condition_ids: string[]; category: typeof conditionCategories[number]; label: string; criterion: string; action_text: string; attachments: Attachment[]; trigger_attachments: Attachment[]; reply_attachments: Attachment[]; action_attachments: Attachment[] };
const fresh = (): Editor => ({ item_id: null, customer_trigger: '', reply_text: '', condition_ids: [], category: 'customer', label: '', criterion: '', action_text: '', attachments: [], trigger_attachments: [], reply_attachments: [], action_attachments: [] });

export function Engine2SourcesPage({ kind }: { kind: 'card' | 'condition' }) {
  const scope = useScope();
  const args = { workspaceId: scope.workspaceId, system: scope.system };
  const qc = useQueryClient();
  const { data } = useSuspenseQuery(engine2SourcesQuery(scope));
  useEngine2Live(scope);
  const items = useQuery({ ...catalogListQuery(scope), enabled: kind === 'card' }).data ?? [];
  const itemName = (id: string | null) => id ? items.find(i => i.id === id)?.name ?? 'منتج' : 'كل المنتجات';
  const [editor, setEditor] = useState<Editor | null>(null);
  const [search, setSearch] = useState('');
  const [mediaBusy, setMediaBusy] = useState(false);
  const sections = useFormSections();
  const saveCard = useServerFn(saveGuidance2);
  const saveCondition = useServerFn(saveReplyCondition);
  const remove = useServerFn(deleteEngine2Source);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ['engine2-sources', scope.workspaceId, scope.system] }); void qc.invalidateQueries({ queryKey: ['engine2', scope.workspaceId, scope.system] }); };
  const saving = useMutation({ mutationFn: async (e: Editor) => {
    const id = e.id ? { id: e.id } : {};
    if (kind === 'card') return saveCard({ data: { ...args, ...id, card: { item_id: e.item_id, customer_trigger: e.customer_trigger, reply_text: e.reply_text, condition_ids: e.condition_ids, action_text: e.action_text, trigger_attachments: e.trigger_attachments, reply_attachments: e.reply_attachments, action_attachments: e.action_attachments } } });
    return saveCondition({ data: { ...args, ...id, condition: { category: e.category, label: e.label, criterion: e.criterion, attachments: e.attachments } } });
  }, onSuccess: () => { refresh(); setEditor(null); toast.success('تم الحفظ'); }, onError: e => toast.error(/timeout|timed out|fetch|network|504|502/i.test(e.message) ? 'استغرقت معالجة المرفقات وقتًا أطول من المسموح؛ حاول مرة أخرى أو قلل عدد الصور' : e.message || 'تعذر الحفظ') });
  const deleting = useMutation({ mutationFn: (id: string) => remove({ data: { ...args, kind, id } }), onSuccess: refresh, onError: e => toast.error(e.message) });
  const title = kind === 'card' ? 'بطاقات التوجيه' : 'ضوابط وشروط الرد';
  const cards = data.cards.filter(c => `${c.customer_trigger} ${c.reply_text} ${c.action_text}`.includes(search));
  const conditions = data.conditions.filter(c => `${c.label} ${c.criterion}`.includes(search));
  function submit() {
    if (!editor || mediaBusy) return;
    if (kind === 'card' && ((!editor.customer_trigger.trim() && !editor.trigger_attachments.length) || (!editor.reply_text.trim() && !editor.reply_attachments.length && !editor.action_text.trim() && !editor.action_attachments.length))) { toast.error('أضف سؤال العميل والرد أو الإجراء، بالنص أو المرفقات'); return; }
    if (kind === 'condition' && !editor.label.trim()) { toast.error('اكتب نص الضابط'); return; }
    saving.mutate(editor);
  }
  return <div className="min-w-0">
    <PageHeader title={title} action={<Button size="sm" onClick={() => setEditor(fresh())}><Plus />إضافة</Button>} />
    <Input aria-label="بحث" placeholder="بحث" value={search} onChange={e => setSearch(e.target.value)} className="mb-5 bg-field" />
    <div className="space-y-3">{kind === 'card' ? cards.map(c => <article key={c.id} className="min-w-0 rounded-lg border border-border bg-card p-4"><div className="flex items-start gap-3"><MessageSquare className="mt-1 size-5 shrink-0 text-brand" /><div className="min-w-0 flex-1"><h2 className="whitespace-pre-wrap break-words text-base font-bold">{c.customer_trigger || 'سؤال بالصوت أو الصورة'}</h2><span className="mt-1 inline-flex items-center gap-1 rounded-full bg-brand/10 px-2 py-0.5 text-xs text-brand"><Package className="size-3" />{itemName(c.item_id)}</span></div><Button variant="ghost" size="icon" title="تعديل البطاقة" aria-label="تعديل البطاقة" onClick={() => setEditor({ ...fresh(), id: c.id, item_id: c.item_id, customer_trigger: c.customer_trigger, reply_text: c.reply_text, condition_ids: c.condition_ids, action_text: c.action_text, trigger_attachments: parseAttachments(c.trigger_attachments), reply_attachments: parseAttachments(c.reply_attachments), action_attachments: parseAttachments(c.action_attachments) })}><Pencil /></Button><Confirm title="حذف البطاقة؟" description="لن يقرأها المحرك في التشغيلات التالية." destructive trigger={<Button variant="ghost" size="icon" disabled={deleting.isPending} title="حذف البطاقة" aria-label="حذف البطاقة"><Trash2 /></Button>} onConfirm={() => deleting.mutate(c.id)} /></div><p className="mt-3 whitespace-pre-wrap break-words text-sm leading-7">{c.reply_text}</p><GuidanceMediaList value={parseAttachments(c.trigger_attachments)} /><GuidanceMediaList value={parseAttachments(c.reply_attachments)} />{(c.action_text || parseAttachments(c.action_attachments).length > 0) && <div className="mt-3 space-y-2 border-t border-border pt-3"><h3 className="text-sm font-bold">الإجراء مع الرد</h3><p className="whitespace-pre-wrap break-words text-sm">{c.action_text}</p><GuidanceMediaList value={parseAttachments(c.action_attachments)} /></div>}<ul className="mt-4 space-y-2 border-t border-border pt-3">{c.condition_ids.map(id => <li key={id} className="flex items-start gap-2 text-xs leading-6"><ShieldCheck className="mt-1 size-4 shrink-0 text-success" /><span>{data.conditions.find(x => x.id === id)?.label ?? 'ضابط غير متاح'}</span></li>)}</ul></article>) : conditions.map(c => <article key={c.id} className="flex min-w-0 items-start gap-3 rounded-lg border border-border bg-card p-4"><ShieldCheck className="mt-1 size-5 shrink-0 text-brand" /><div className="min-w-0 flex-1"><span className="text-xs text-muted-foreground">{categoryNames[c.category] ?? c.category}</span><h2 className="mt-1 break-words text-sm font-semibold leading-7">{c.label}</h2>{c.criterion && <><h3 className="mt-3 text-xs font-bold">المعيار</h3><p className="whitespace-pre-wrap break-words text-sm leading-7">{c.criterion}</p></>}<GuidanceMediaList value={parseAttachments(c.attachments)} /></div><Button size="icon" variant="ghost" title="تعديل الضابط" aria-label="تعديل الضابط" onClick={() => setEditor({ ...fresh(), id: c.id, category: conditionCategories.find(x => x === c.category) ?? 'customer', label: c.label, criterion: c.criterion, attachments: parseAttachments(c.attachments) })}><Pencil /></Button><Confirm title="حذف الضابط؟" description="الضابط المرتبط ببطاقات يجب فك ارتباطه أولًا." destructive trigger={<Button size="icon" variant="ghost" disabled={deleting.isPending} title="حذف الضابط" aria-label="حذف الضابط"><Trash2 /></Button>} onConfirm={() => deleting.mutate(c.id)} /></article>)}</div>
    {(kind === 'card' ? cards.length : conditions.length) === 0 && <p className="py-12 text-center text-sm text-muted-foreground">لا توجد نتائج</p>}
    {editor && <FullScreenForm title={editor.id ? `تعديل ${kind === 'card' ? 'بطاقة التوجيه' : 'الضابط'}` : `إضافة ${kind === 'card' ? 'بطاقة توجيه' : 'ضابط'}`} sections={sections} onClose={() => { if (!saving.isPending && !mediaBusy) setEditor(null); }} footer={<><Button onClick={submit} disabled={saving.isPending || mediaBusy}>{saving.isPending ? (hasMedia(editor) ? 'جارٍ معالجة الصور وحفظ البطاقة…' : 'جارٍ الحفظ…') : 'حفظ'}</Button><Button variant="ghost" disabled={saving.isPending || mediaBusy} onClick={() => setEditor(null)}>إلغاء</Button></>}>
      <FormSection plain title={kind === 'card' ? 'سؤال العميل والرد' : 'بيانات الضابط'} icon={MessageSquare}>
        {kind === 'card' ? <><label className="block space-y-2 text-sm font-semibold">المنتج المرتبط بالرد<select aria-label="المنتج المرتبط بالرد" className="h-10 w-full rounded-lg border border-input bg-field px-3 font-normal" value={editor.item_id ?? ''} onChange={e => setEditor({ ...editor, item_id: e.target.value || null })}><option value="">كل المنتجات</option>{items.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}</select></label><label className="block space-y-2 text-sm font-semibold">سؤال العميل<Textarea value={editor.customer_trigger} maxLength={12000} onChange={e => setEditor({ ...editor, customer_trigger: e.target.value })} /></label><GuidanceMediaEditor scope={scope} label="سؤال العميل" value={editor.trigger_attachments} onChange={trigger_attachments => setEditor(e => e ? { ...e, trigger_attachments } : e)} onBusy={setMediaBusy} /><label className="block space-y-2 text-sm font-semibold">الرد<Textarea value={editor.reply_text} maxLength={24000} className="min-h-44" onChange={e => setEditor({ ...editor, reply_text: e.target.value })} /></label><GuidanceMediaEditor scope={scope} label="الرد" value={editor.reply_attachments} onChange={reply_attachments => setEditor(e => e ? { ...e, reply_attachments } : e)} onBusy={setMediaBusy} /><label className="block space-y-2 text-sm font-semibold">الإجراء مع الرد<Textarea value={editor.action_text} maxLength={12000} onChange={e => setEditor({ ...editor, action_text: e.target.value })} /></label><GuidanceMediaEditor scope={scope} label="الإجراء مع الرد" value={editor.action_attachments} onChange={action_attachments => setEditor(e => e ? { ...e, action_attachments } : e)} onBusy={setMediaBusy} /></> : <><label className="block space-y-2 text-sm font-semibold">التصنيف<select className="h-10 w-full rounded-lg border border-input bg-field px-3" value={editor.category} onChange={e => { const category = conditionCategories.find(x => x === e.target.value); if (category) setEditor({ ...editor, category }); }}>{conditionCategories.map(c => <option key={c} value={c}>{categoryNames[c]}</option>)}</select></label><label className="block space-y-2 text-sm font-semibold">نص الضابط<Textarea value={editor.label} maxLength={300} onChange={e => setEditor({ ...editor, label: e.target.value })} /></label><label className="block space-y-2 text-sm font-semibold">المعيار<Textarea value={editor.criterion} maxLength={12000} className="min-h-36" onChange={e => setEditor({ ...editor, criterion: e.target.value })} /></label><GuidanceMediaEditor scope={scope} label="الضابط والمعيار" value={editor.attachments} onChange={attachments => setEditor(e => e ? { ...e, attachments } : e)} onBusy={setMediaBusy} /></>}
      </FormSection>
      {kind === 'card' && <FormSection title="ضوابط الاستخدام" icon={ShieldCheck} tone="scope" filled={editor.condition_ids.length > 0}>{/* The part keeps one fixed height; only its list scrolls, so the form never grows with the number of conditions. */}<p className="mb-2 text-xs text-muted-foreground">اختياري — البطاقة بدون ضوابط تُعتمد تلقائيًا متى رشّحها المحرك. المحدد: {editor.condition_ids.length}</p><div className="h-64 min-w-0 overflow-y-auto overscroll-contain rounded-xl border border-field-border/70 px-3 py-1 pe-2">{conditionGroups.map(g => { const items = data.conditions.filter(c => c.category === g.key); if (!items.length) return null; const picked = items.filter(c => editor.condition_ids.includes(c.id)).length; return <section key={g.key} className="py-2"><h4 className="sticky top-0 z-10 flex items-center gap-2 bg-background/95 py-1 text-xs font-bold text-muted-foreground"><g.icon className="size-4 shrink-0" /><span className="min-w-0 flex-1">{g.title}</span>{picked > 0 && <span className="rounded-full bg-brand/10 px-2 text-brand">{picked}</span>}</h4>{items.map(c => <label key={c.id} className="flex items-start gap-3 py-2 text-sm leading-6"><Checkbox className="mt-1 shrink-0" checked={editor.condition_ids.includes(c.id)} onCheckedChange={checked => setEditor({ ...editor, condition_ids: checked ? [...editor.condition_ids, c.id] : editor.condition_ids.filter(id => id !== c.id) })} /><span>{c.label}{c.criterion && <span className="block whitespace-pre-wrap text-xs text-muted-foreground">{c.criterion}</span>}</span></label>)}</section>; })}{!data.conditions.length && <p className="text-sm text-muted-foreground">لا توجد ضوابط محفوظة.</p>}</div></FormSection>}
    </FullScreenForm>}
  </div>;
}