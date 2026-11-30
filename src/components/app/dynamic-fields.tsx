// Account-defined data fields: management list and per-item/per-variant value editor.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { dataFieldsQuery, recordValuesQuery, useDeleteDataField, useSaveDataField, useSaveFieldValue, useSaveRecordValues, useSetDataFieldActive, type DataField, type FieldValue } from "@/lib/fields";
import { FIELD_SCOPE_LABELS, FIELD_TYPES, FIELD_TYPE_LABELS, generateFieldKey, type FieldType } from "@/core/registry/fields";
import type { FieldScope as BaseScope } from "@/core/registry/fields";
type FieldScope = BaseScope | "faq";
const scopeLabel = (s: FieldScope) => s === "faq" ? "السؤال الشائع" : FIELD_SCOPE_LABELS[s];
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, Confirm } from "./states";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Settings2 } from "lucide-react";

const sel = "h-9 rounded-md border bg-background px-2 text-sm";

/** Shape the form of ONE scope: add, rename, toggle or delete its custom fields. Keys are generated, never typed. */
export function ScopedFieldsManager({ scope, defaultOpen = false }: { scope: FieldScope; defaultOpen?: boolean }) {
  const s = useScope();
  const q = useQuery(dataFieldsQuery(s));
  const save = useSaveDataField(s);
  const toggle = useSetDataFieldActive(s);
  const del = useDeleteDataField(s);
  const blank = { label: "", description: "", data_type: "text" as FieldType };
  const [open, setOpen] = useState(defaultOpen);
  const [nf, setNf] = useState(blank);
  const [edit, setEdit] = useState<{ id: string; label: string; description: string; data_type: string } | null>(null);
  const canEdit = s.role === "owner" || s.role === "admin";
  const addField = () => {
    if (save.isPending || nf.label.trim().length < 2) return;
    save.mutate({ ...nf, label: nf.label.trim(), scope, field_key: generateFieldKey(), description: nf.description.trim() || null }, { onSuccess: () => { toast.success("تمت إضافة الخانة للنموذج"); setNf(blank); }, onError: (er) => toast.error(er.message) });
  };
  const saveEdit = (f: DataField) => {
    if (!edit || save.isPending || edit.label.trim().length < 2) return;
    save.mutate({ id: f.id, scope: f.scope, field_key: f.field_key, label: edit.label.trim(), description: edit.description.trim() || null, data_type: edit.data_type }, { onSuccess: () => { toast.success("تم الحفظ"); setEdit(null); }, onError: (er) => toast.error(er.message) });
  };
  if (!canEdit) return null;
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} />;
  const fields = (q.data ?? []).filter((f) => f.scope === scope);
  return (
    <div className="space-y-2 rounded-md border border-dashed p-3">
      <button type="button" className="text-sm font-medium text-primary" onClick={() => setOpen((o) => !o)}>{open ? "إخفاء تخصيص النموذج" : `تخصيص خانات نموذج ${scopeLabel(scope)} (${fields.length})`}</button>
      {open && (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">أي خانة تضيفها هنا تظهر في نموذج كل {scopeLabel(scope)} (الجديد والحالي)، وحذفها يزيلها من النموذج للجميع.</p>
          {fields.map((f) => edit?.id === f.id ? (
            <div key={f.id} className="grid gap-2 sm:grid-cols-[1fr_1fr_9rem_auto_auto]" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); saveEdit(f); } }}>
              <Input value={edit.label} onChange={(e) => setEdit({ ...edit, label: e.target.value })} />
              <Input placeholder="وصف" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
              <select className={sel} value={edit.data_type} onChange={(e) => setEdit({ ...edit, data_type: e.target.value })}>{FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABELS[t]}</option>)}</select>
              <Button size="sm" type="button" disabled={save.isPending} onClick={(e) => { e.stopPropagation(); saveEdit(f); }}>حفظ</Button>
              <Button size="sm" type="button" variant="ghost" onClick={() => setEdit(null)}>إلغاء</Button>
            </div>
          ) : (
            <div key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
              <span className="space-x-2 space-x-reverse"><strong>{f.label}</strong> <Badge variant="outline">{FIELD_TYPE_LABELS[f.data_type as FieldType] ?? f.data_type}</Badge></span>
              <span className="flex items-center gap-2">
                <label className="flex items-center gap-1 text-xs"><Switch checked={f.active} onCheckedChange={(a) => toggle.mutate({ id: f.id, active: a }, { onError: (er) => toast.error(er.message) })} />{f.active ? "ظاهرة" : "مخفية"}</label>
                <Button size="sm" type="button" variant="ghost" onClick={() => setEdit({ id: f.id, label: f.label, description: f.description ?? "", data_type: f.data_type })}>تعديل</Button>
                <Confirm trigger={<Button size="sm" type="button" variant="ghost">حذف</Button>} title={`حذف خانة «${f.label}»؟`} description="ستختفي من النموذج وتُحذف قيمها المسجلة." onConfirm={() => del.mutate(f.id, { onSuccess: () => toast.success("تم الحذف"), onError: (er) => toast.error(er.message) })} />
              </span>
            </div>
          ))}
          <div className="grid gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]" onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") { e.preventDefault(); addField(); } }}>
            <Input placeholder="اسم الخانة (مثل: الخامة)" value={nf.label} onChange={(e) => setNf({ ...nf, label: e.target.value })} />
            <select className={sel} value={nf.data_type} onChange={(e) => setNf({ ...nf, data_type: e.target.value as FieldType })}>{FIELD_TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABELS[t]}</option>)}</select>
            <Input placeholder="وصف يساعد محرك الرد (اختياري)" value={nf.description} onChange={(e) => setNf({ ...nf, description: e.target.value })} />
            <Button type="button" size="sm" disabled={save.isPending || nf.label.trim().length < 2} onClick={(e) => { e.stopPropagation(); addField(); }}>إضافة خانة</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Custom inputs of one form scope for create AND edit. Call persist(recordId) after the record itself is saved. */
export function useCustomFields(scope: FieldScope, recordId?: string | null) {
  const s = useScope();
  const fq = useQuery(dataFieldsQuery(s));
  const vq = useQuery(recordValuesQuery(s, scope, recordId));
  const save = useSaveRecordValues(s);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const before = vq.data ?? {};
  const fields = (fq.data ?? []).filter((f) => f.scope === scope && f.active);
  const values = { ...before, ...draft };
  const persist = async (id: string) => {
    if (!fields.length || !Object.keys(draft).length) return;
    await save.mutateAsync({ scope, recordId: id, fields, values, before: recordId === id ? before : {} });
    setDraft({});
  };
  const reset = () => setDraft({});
  const inputs = (
    <div className="space-y-2">
      {fields.map((f) => <CustomInput key={f.id} f={f} value={values[f.id] ?? ""} onChange={(x) => setDraft((d) => ({ ...d, [f.id]: x }))} />)}
      <ScopedFieldsManager scope={scope} />
    </div>
  );
  return { inputs, persist, reset, busy: save.isPending };
}

function CustomInput({ f, value, onChange }: { f: DataField; value: string; onChange: (v: string) => void }) {
  return (
    <label className="block space-y-1.5 text-sm">
      <span className="font-medium">{f.label}</span>
      {f.data_type === "boolean" ? (
        <select className={`${sel} w-full`} value={value} onChange={(e) => onChange(e.target.value)}><option value="">—</option><option value="true">نعم</option><option value="false">لا</option></select>
      ) : f.data_type === "long_text" ? (
        <Textarea value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input type={f.data_type === "date" ? "date" : "text"} dir={["number", "money", "date"].includes(f.data_type) ? "ltr" : undefined} value={value}
          placeholder={FIELD_TYPE_LABELS[f.data_type as FieldType]} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

/** Values of active fields of one scope for one item/variant. */
export function FieldValuesEditor({ scope, ownerId, fields, values }: { scope: "item" | "variant"; ownerId: string; fields: DataField[]; values: FieldValue[] }) {
  const s = useScope();
  const save = useSaveFieldValue(s);
  const active = fields.filter((f) => f.scope === scope && f.active);
  const [draft, setDraft] = useState<Record<string, string>>({});
  if (!active.length) return <p className="text-xs text-muted-foreground">لا توجد خانات {scope === "item" ? "للمنتج" : "للمتغيرات"} — أضفها من «تخصيص خانات النموذج» بالأسفل.</p>;
  return (
    <div className="space-y-2">
      {active.map((f) => {
        const cur = values.find((v) => v.owner_id === ownerId && v.field_id === f.id)?.value ?? "";
        const val = draft[f.id] ?? cur;
        const commit = (next: string) => { if (next === cur) return; save.mutate({ scope, ownerId, field: f, value: next }, { onSuccess: () => { toast.success(`تم حفظ «${f.label}»`); setDraft((d) => { const n = { ...d }; delete n[f.id]; return n; }); }, onError: (e) => toast.error(e.message) }); };
        return (
          <label key={f.id} className="grid grid-cols-[8rem_1fr] items-center gap-2 text-sm">
            <span className="font-medium">{f.label}</span>
            {f.data_type === "boolean" ? (
              <select className={sel} value={val} onChange={(e) => commit(e.target.value)}><option value="">—</option><option value="true">نعم</option><option value="false">لا</option></select>
            ) : (
              <Input type={f.data_type === "date" ? "date" : "text"} dir={["number", "money", "date"].includes(f.data_type) ? "ltr" : undefined} value={val}
                placeholder={FIELD_TYPE_LABELS[f.data_type as FieldType]} onChange={(e) => setDraft((d) => ({ ...d, [f.id]: e.target.value }))} onBlur={(e) => commit(e.target.value)} />
            )}
          </label>
        );
      })}
    </div>
  );
}

/** Page-level button: customize a scope's form template without opening a create dialog. Owner/admin only. */
export function FieldsTemplateButton({ scope }: { scope: FieldScope }) {
  const s = useScope();
  if (s.role !== "owner" && s.role !== "admin") return null;
  return (
    <Dialog>
      <DialogTrigger asChild><Button size="sm" type="button" variant="outline" className="gap-1.5"><Settings2 className="size-4" />تخصيص النموذج</Button></DialogTrigger>
      <DialogContent dir="rtl" className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader><DialogTitle>تخصيص خانات نموذج {scopeLabel(scope)}</DialogTitle></DialogHeader>
        <ScopedFieldsManager scope={scope} defaultOpen />
      </DialogContent>
    </Dialog>
  );
}
