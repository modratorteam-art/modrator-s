// Reusable sections for the product/service detail page.
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import {
  itemAuditQuery, learningCasesQuery, useDeleteKnowledge, useDeleteVariant, useReviewCase, useSaveItem,
  useSaveKnowledge, useSaveVariant, type CatalogItem, type ItemKnowledge, type ItemVariant, type KnowledgeKind, type LearningCase,
} from "@/lib/catalog";
import { REVIEW_STATUS, FLOW_STATUS, fmtDate, fmtMoney } from "@/lib/format";
import { flowsQuery } from "@/lib/operations";
import { Link } from "@tanstack/react-router";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Confirm, Field, NotActiveNote, LoadingState, ErrorState } from "./states";
import { FieldValuesEditor, ScopedFieldsManager, useCustomFields } from "./dynamic-fields";
import { dataFieldsQuery, fieldValuesQuery, type DataField, type FieldValue } from "@/lib/fields";

const err = (e: Error) => toast.error(`فشل العملية: ${e.message}`);

export function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <h2 className="font-semibold"><span className="text-muted-foreground">{n}. </span>{title}</h2>
      {children}
    </Card>
  );
}

function asRecord(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, String(x ?? "")]));
}

/** Product-level catalog fields + general attributes, shown inside the product form section. */
export function ItemFieldsSection({ item }: { item: CatalogItem }) {
  const s = useScope();
  const saveItem = useSaveItem(s);
  const attrs = asRecord(item.attributes);
  const [na, setNa] = useState({ k: "", v: "" });
  const fq = useQuery(dataFieldsQuery(s));
  const vq = useQuery(fieldValuesQuery(s, item.id, []));
  const dfs = fq.data ?? [];
  const saveAttrs = (next: Record<string, string>) =>
    saveItem.mutate({ id: item.id, input: { name: item.name, attributes: next } }, { onSuccess: () => toast.success("تم حفظ الخصائص"), onError: err });
  return (
    <>
      <div className="space-y-2 border-t pt-3">
        <p className="text-sm font-medium">خانات المنتج</p>
        <FieldValuesEditor scope="item" ownerId={item.id} fields={dfs} values={vq.data?.item ?? []} />
        <ScopedFieldsManager scope="item" />
      </div>
      <div className="space-y-2 border-t pt-3">
        <p className="text-sm font-medium">خصائص عامة (تنطبق على كل الباقات)</p>
        {Object.keys(attrs).length === 0 && <p className="text-sm text-muted-foreground">لا توجد خصائص.</p>}
        {Object.entries(attrs).map(([k, v]) => (
          <div key={k} className="flex items-center justify-between text-sm">
            <span><strong>{k}:</strong> {v}</span>
            <Confirm trigger={<Button size="sm" variant="ghost">حذف</Button>} title="حذف الخاصية؟"
              onConfirm={() => { const n = { ...attrs }; delete n[k]; saveAttrs(n); }} />
          </div>
        ))}
        <form className="grid grid-cols-[1fr_1fr_auto] gap-2" onSubmit={(e) => {
          e.preventDefault(); saveAttrs({ ...attrs, [na.k.trim()]: na.v.trim() }); setNa({ k: "", v: "" });
        }}>
          <Input placeholder="الخاصية" value={na.k} onChange={(e) => setNa({ ...na, k: e.target.value })} />
          <Input placeholder="القيمة" value={na.v} onChange={(e) => setNa({ ...na, v: e.target.value })} />
          <Button size="sm" type="submit" disabled={!na.k.trim() || saveItem.isPending}>إضافة</Button>
        </form>
      </div>
    </>
  );
}

export function VariantsSection({ item, variants }: { item: CatalogItem; variants: ItemVariant[] }) {
  const s = useScope();
  const saveV = useSaveVariant(s, item.id);
  const delV = useDeleteVariant(s, item.id);
  const [nv, setNv] = useState({ name: "", price: "", notes: "" });
  const fq = useQuery(dataFieldsQuery(s));
  const vq = useQuery(fieldValuesQuery(s, item.id, variants.map((x) => x.id)));
  const dfs = fq.data ?? [];

  return (
    <>
      <p className="text-sm">السعر الأساسي: <strong>{fmtMoney(item.price, item.currency)}</strong></p>
      <div className="space-y-2">
        <p className="text-sm font-medium">{s.system === "ecommerce" ? "المتغيرات (مقاس، لون…)" : "الباقات / الخيارات"}</p>
        {variants.length === 0 && <p className="text-sm text-muted-foreground">لا توجد متغيرات.</p>}
        {variants.map((x) => <VariantCard key={x.id} x={x} currency={item.currency} onSave={(p, done) => saveV.mutate({ id: x.id, name: x.name, price: x.price, notes: x.notes, attributes: asRecord(x.attributes), ...p }, { onSuccess: () => { toast.success("تم الحفظ"); done?.(); }, onError: err })}
          onDelete={() => delV.mutate(x.id, { onSuccess: () => toast.success("تم الحذف"), onError: err })} busy={saveV.isPending} fields={dfs} values={vq.data?.variant ?? []} />)}
        <form className="grid grid-cols-[1fr_6rem_auto] gap-2" onSubmit={(e) => {
          e.preventDefault();
          const price = nv.price.trim() === "" ? null : Number(nv.price);
          if (price != null && Number.isNaN(price)) { toast.error("السعر غير صالح"); return; }
          saveV.mutate({ name: nv.name.trim(), price, notes: nv.notes || null },
            { onSuccess: () => { toast.success("تمت الإضافة"); setNv({ name: "", price: "", notes: "" }); }, onError: err });
        }}>
          <Input placeholder="الاسم" value={nv.name} onChange={(e) => setNv({ ...nv, name: e.target.value })} />
          <Input placeholder="السعر" dir="ltr" value={nv.price} onChange={(e) => setNv({ ...nv, price: e.target.value })} />
          <Button size="sm" type="submit" disabled={!nv.name.trim() || saveV.isPending}>إضافة</Button>
        </form>
        <ScopedFieldsManager scope="variant" />
      </div>
    </>
  );
}

type VariantPatch = { name?: string; price?: number | null; notes?: string | null; attributes?: Record<string, string> };

function VariantCard({ x, currency, onSave, onDelete, busy, fields, values }: { x: ItemVariant; currency: string; onSave: (p: VariantPatch, done?: () => void) => void; onDelete: () => void; busy: boolean; fields: DataField[]; values: FieldValue[] }) {
  const attrs = asRecord(x.attributes);
  const [na, setNa] = useState({ k: "", v: "" });
  const [editV, setEditV] = useState<{ name: string; price: string; notes: string } | null>(null);
  const [editA, setEditA] = useState<{ old: string; k: string; v: string } | null>(null);
  return (
    <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
      {editV ? (
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault();
          const price = editV.price.trim() === "" ? null : Number(editV.price);
          if (price != null && Number.isNaN(price)) { toast.error("السعر غير صالح"); return; }
          onSave({ name: editV.name.trim(), price, notes: editV.notes.trim() || null }, () => setEditV(null));
        }}>
          <div className="grid grid-cols-[1fr_6rem] gap-2">
            <Input placeholder="الاسم" value={editV.name} onChange={(e) => setEditV({ ...editV, name: e.target.value })} />
            <Input placeholder="السعر" dir="ltr" value={editV.price} onChange={(e) => setEditV({ ...editV, price: e.target.value })} />
          </div>
          <Textarea placeholder="ملاحظات" value={editV.notes} onChange={(e) => setEditV({ ...editV, notes: e.target.value })} />
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={!editV.name.trim() || busy}>حفظ</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setEditV(null)}>إلغاء</Button>
          </div>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold">{x.name} <span className="font-normal text-muted-foreground">· {fmtMoney(x.price, currency)}</span></span>
          <span className="flex">
            <Button size="sm" variant="ghost" onClick={() => setEditV({ name: x.name, price: x.price == null ? "" : String(x.price), notes: x.notes ?? "" })}>تعديل</Button>
            <Confirm trigger={<Button size="sm" variant="ghost">حذف</Button>} title="حذف الباقة وكل خصائصها؟" onConfirm={onDelete} />
          </span>
        </div>
      )}
      {!editV && x.notes && <p className="text-muted-foreground">{x.notes}</p>}
      <div className="space-y-1 border-s-2 ps-3">
        <p className="text-xs font-medium text-muted-foreground">خانات المتغير</p>
        <FieldValuesEditor scope="variant" ownerId={x.id} fields={fields} values={values} />
      </div>
      <div className="space-y-1 border-s-2 ps-3">
        <p className="text-xs font-medium text-muted-foreground">خصائص هذه الباقة</p>
        {Object.keys(attrs).length === 0 && <p className="text-xs text-muted-foreground">لا توجد خصائص — أضف مثلًا «مدة التنفيذ».</p>}
        {Object.entries(attrs).map(([k, v]) => editA?.old === k ? (
          <form key={k} className="grid grid-cols-[1fr_1fr_auto_auto] gap-2" onSubmit={(e) => {
            e.preventDefault();
            const n: Record<string, string> = {};
            for (const [kk, vv] of Object.entries(attrs)) { if (kk === k) n[editA.k.trim()] = editA.v.trim(); else n[kk] = vv; }
            onSave({ attributes: n }, () => setEditA(null));
          }}>
            <Input value={editA.k} onChange={(e) => setEditA({ ...editA, k: e.target.value })} />
            <Input value={editA.v} onChange={(e) => setEditA({ ...editA, v: e.target.value })} />
            <Button size="sm" type="submit" disabled={!editA.k.trim() || !editA.v.trim() || busy}>حفظ</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setEditA(null)}>إلغاء</Button>
          </form>
        ) : (
          <div key={k} className="flex items-center justify-between">
            <span><strong>{k}:</strong> {v}</span>
            <span className="flex">
              <Button size="sm" variant="ghost" onClick={() => setEditA({ old: k, k, v })}>تعديل</Button>
              <Button size="sm" variant="ghost" onClick={() => { const n = { ...attrs }; delete n[k]; onSave({ attributes: n }); }}>حذف</Button>
            </span>
          </div>
        ))}
        <form className="grid grid-cols-[1fr_1fr_auto] gap-2" onSubmit={(e) => {
          e.preventDefault(); onSave({ attributes: { ...attrs, [na.k.trim()]: na.v.trim() } }); setNa({ k: "", v: "" });
        }}>
          <Input placeholder="الخاصية (مدة التنفيذ)" value={na.k} onChange={(e) => setNa({ ...na, k: e.target.value })} />
          <Input placeholder="القيمة (3 أيام)" value={na.v} onChange={(e) => setNa({ ...na, v: e.target.value })} />
          <Button size="sm" type="submit" disabled={!na.k.trim() || !na.v.trim() || busy}>إضافة</Button>
        </form>
      </div>
    </div>
  );
}

export function KnowledgeSection({ itemId, kind, entries, placeholder, itemized }: { itemId: string; kind: KnowledgeKind; entries: ItemKnowledge[]; placeholder: string; itemized?: boolean }) {
  const s = useScope();
  const save = useSaveKnowledge(s, itemId);
  const del = useDeleteKnowledge(s, itemId);
  const [edit, setEditRaw] = useState<{ id?: string; title: string; body: string } | null>(null);
  const cf = useCustomFields("faq", edit?.id);
  const setEdit = (e: typeof edit) => { if (!edit || !e || e.id !== edit.id) cf.reset(); setEditRaw(e); };
  const list = entries.filter((e) => e.kind === kind);
  return (
    <>
      {list.length === 0 && !edit && <p className="text-sm text-muted-foreground">لا توجد عناصر بعد.</p>}
      {list.map((k) => (
        <div key={k.id} className="space-y-1 rounded-lg bg-muted/50 p-3 text-sm">
          <p className="font-semibold">{k.title}</p>
          {itemized ? (
            <ul className="list-disc space-y-1 ps-5 text-muted-foreground">
              {k.body.split("\n").map((l) => l.trim()).filter(Boolean).map((l, i) => <li key={i}>{l}</li>)}
            </ul>
          ) : (
            <p className="whitespace-pre-wrap text-muted-foreground">{k.body}</p>
          )}
          <div className="flex gap-1">
            <Button size="sm" variant="ghost" onClick={() => setEdit({ id: k.id, title: k.title, body: k.body })}>تعديل</Button>
            <Confirm trigger={<Button size="sm" variant="ghost">حذف</Button>} title="حذف هذا العنصر؟"
              onConfirm={() => del.mutate(k.id, { onSuccess: () => toast.success("تم الحذف"), onError: err })} />
          </div>
        </div>
      ))}
      {edit ? (
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ ...edit, kind, title: edit.title.trim(), body: itemized ? edit.body.split("\n").map((l) => l.trim()).filter(Boolean).join("\n") : edit.body.trim() },
            { onSuccess: async (id) => { try { if (kind === "faq") await cf.persist(id); toast.success("تم الحفظ"); setEdit(null); } catch (er) { err(er as Error); } }, onError: err });
        }}>
          <Input placeholder={placeholder} value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
          {itemized ? (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">اكتب كل شرط في سطر مستقل وقصير (يفضّل فيه رقم أو مهلة). يقرأ المحرك كل سطر على حدة ويرد به.</p>
              {(edit.body.split("\n").length ? edit.body.split("\n") : [""]).map((line, i, arr) => (
                <div key={i} className="flex gap-1">
                  <Input placeholder="مثال: الإلغاء قبل 48 ساعة يسترجع 50%" value={line}
                    onChange={(e) => { const a = [...arr]; a[i] = e.target.value; setEdit({ ...edit, body: a.join("\n") }); }} />
                  <Button size="sm" type="button" variant="ghost" disabled={arr.length === 1}
                    onClick={() => setEdit({ ...edit, body: arr.filter((_, j) => j !== i).join("\n") })}>حذف</Button>
                </div>
              ))}
              <Button size="sm" type="button" variant="outline" onClick={() => setEdit({ ...edit, body: edit.body + "\n" })}>+ إضافة شرط</Button>
            </div>
          ) : (
            <Textarea placeholder="التفاصيل" value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} />
          )}
          {kind === "faq" && cf.inputs}
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={!edit.title.trim() || !edit.body.trim() || save.isPending || cf.busy}>حفظ</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setEdit(null)}>إلغاء</Button>
          </div>
        </form>
      ) : (
        <Button size="sm" variant="outline" onClick={() => setEdit({ title: "", body: "" })}>إضافة</Button>
      )}
    </>
  );
}

export function AiSettingsSection({ item }: { item: CatalogItem }) {
  const s = useScope();
  const save = useSaveItem(s);
  const cur = asRecord(item.ai_settings);
  const [v, setV] = useState({ tone: cur["tone"] ?? "", instructions: cur["instructions"] ?? "", forbidden: cur["forbidden"] ?? "" });
  return (
    <form className="space-y-3" onSubmit={(e) => {
      e.preventDefault();
      save.mutate({ id: item.id, input: { name: item.name, ai_settings: v } }, { onSuccess: () => toast.success("تم حفظ الإعدادات"), onError: err });
    }}>
      <NotActiveNote>إعدادات خاصة بهذا العنصر تُحفظ هنا؛ محرك الردود يطبّق حاليًا إعدادات النظام العامة.</NotActiveNote>
      <Field label="نبرة الرد"><Input value={v.tone} onChange={(e) => setV({ ...v, tone: e.target.value })} /></Field>
      <Field label="تعليمات خاصة"><Textarea value={v.instructions} onChange={(e) => setV({ ...v, instructions: e.target.value })} /></Field>
      <Field label="ممنوعات (ما لا يجب قوله)"><Textarea value={v.forbidden} onChange={(e) => setV({ ...v, forbidden: e.target.value })} /></Field>
      <Button size="sm" type="submit" disabled={save.isPending}>حفظ</Button>
    </form>
  );
}

const ACTION: Record<string, string> = { INSERT: "إضافة", UPDATE: "تعديل", DELETE: "حذف" };
const ENTITY: Record<string, string> = { catalog_items: "العنصر", item_variants: "متغير", item_knowledge: "معلومة" };

export function AuditSection({ itemId }: { itemId: string }) {
  const s = useScope();
  const { data, isLoading, error } = useQuery(itemAuditQuery(s, itemId));
  if (isLoading) return <LoadingState rows={1} />;
  if (error) return <ErrorState error={error} />;
  if (!data?.length) return <p className="text-sm text-muted-foreground">لا توجد تعديلات مسجلة.</p>;
  return (
    <div className="space-y-1">
      {data.map((a) => (
        <p key={a.id} className="text-sm">
          <span className="text-muted-foreground">{fmtDate(a.created_at)}</span> — {ACTION[a.action] ?? a.action} {ENTITY[a.entity] ?? a.entity}
        </p>
      ))}
    </div>
  );
}

export function LearningSection({ itemId }: { itemId: string }) {
  const s = useScope();
  const { data, isLoading, error } = useQuery(learningCasesQuery(s, itemId));
  return (
    <>
      <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">تُسجَّل الحالات عند الرد اليدوي في محادثة مرتبطة بهذا العنصر. الحالات المعتمدة فقط تُستخدم كمصدر لردود هذا العنصر وحده، ويمكنك رفضها لاحقًا للتراجع.</p>
      {isLoading ? <LoadingState rows={1} /> : error ? <ErrorState error={error} /> : !data?.length ? (
        <p className="text-sm text-muted-foreground">لا توجد حالات تعلم لهذا العنصر.</p>
      ) : data.map((c) => <LearningCaseCard key={c.id} c={c} itemId={itemId} />)}
    </>
  );
}

function LearningCaseCard({ c, itemId }: { c: LearningCase; itemId: string }) {
  const s = useScope();
  const review = useReviewCase(s, itemId);
  const [editing, setEditing] = useState(false);
  const [reply, setReply] = useState(c.edited_reply ?? c.manual_reply ?? "");
  const rows: [string, string | null][] = [
    ["رسالة العميل", c.customer_message], ["السياق", c.context], ["الرد اليدوي", c.manual_reply],
    ["النية المقدرة", c.estimated_intent], ["المسار", c.flow_label], ["المرحلة", c.stage],
    ["النتيجة", c.outcome], ["سبب التدخل البشري", c.human_reason],
  ];
  const act = (review_status: LearningCase["review_status"], edited_reply?: string) =>
    review.mutate({ id: c.id, review_status, edited_reply: edited_reply ?? null }, { onSuccess: () => { toast.success("تم حفظ المراجعة"); setEditing(false); }, onError: err });
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <Badge variant="outline">{REVIEW_STATUS[c.review_status]}</Badge>
      {rows.filter(([, v]) => v).map(([k, v]) => <p key={k}><strong>{k}:</strong> {v}</p>)}
      {c.edited_reply && <p><strong>الرد المعدل:</strong> {c.edited_reply}</p>}
      {c.reviewed_at && <p className="text-xs text-muted-foreground">آخر مراجعة: {fmtDate(c.reviewed_at)}</p>}
      {editing ? (
        <div className="space-y-2">
          <Textarea value={reply} onChange={(e) => setReply(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" disabled={!reply.trim() || review.isPending} onClick={() => act("edited", reply.trim())}>حفظ واعتماد</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>إلغاء</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Confirm trigger={<Button size="sm">اعتماد</Button>} title="اعتماد هذه الحالة؟" onConfirm={() => act("approved")} />
          <Confirm trigger={<Button size="sm" variant="outline">رفض</Button>} title="رفض هذه الحالة؟" onConfirm={() => act("rejected")} />
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>تعديل</Button>
        </div>
      )}
    </div>
  );
}

export function LinkedFlows({ itemId }: { itemId: string }) {
  const s = useScope();
  const { data, isLoading, error } = useQuery(flowsQuery(s));
  if (isLoading) return <LoadingState rows={1} />;
  if (error) return <ErrorState error={error} />;
  const list = (data ?? []).filter((f) => f.item_id === itemId);
  return list.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد مسارات مرتبطة. يمكنك ربط مسار من صفحة المسارات.</p> : (
    <div className="space-y-1">{list.map((f) => (
      <Link key={f.id} to="/app/flows/$id" params={{ id: f.id }} className="flex justify-between text-sm hover:text-link">
        <span>{f.name}</span><span className="text-muted-foreground">{FLOW_STATUS[f.status]}</span>
      </Link>))}</div>
  );
}
