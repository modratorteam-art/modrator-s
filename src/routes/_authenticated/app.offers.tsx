import { useCustomFields, FieldsTemplateButton } from "@/components/app/dynamic-fields";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader, LoadingState, ErrorState, EmptyState, Field } from "@/components/app/states";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useScope } from "@/lib/scope";
import { catalogListQuery } from "@/lib/catalog";
import { recommendationsQuery, useSaveRecommendation, useDeleteRecommendation, type Recommendation } from "@/lib/policies";

const TITLE = "العروض — Modrator";
const DESC = "عروض البيع المكمل والبيع الإضافي والترقية";

export const Route = createFileRoute("/_authenticated/app/offers")({
  head: () => ({ meta: [
    { title: TITLE }, { name: "description", content: DESC },
    { property: "og:title", content: TITLE }, { property: "og:description", content: DESC },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: OffersPage,
});

const TYPES: Record<string, string> = { order_addon: "بيع مكمل على الطلب الحالي", separate_sale: "بيع إضافي منفصل", upgrade: "ترقية (خدمات)" };
const GENERAL = "__general";

function OffersPage() {
  const s = useScope();
  const recs = useQuery(recommendationsQuery(s));
  const items = useQuery(catalogListQuery(s));
  const [editing, setEditing] = useState<Partial<Recommendation> | null>(null);
  if (recs.isLoading || items.isLoading) return <LoadingState />;
  const err = recs.error ?? items.error;
  if (err) return <ErrorState error={err} />;
  const nameOf = (id?: string | null) => (id ? items.data?.find((i) => i.id === id)?.name ?? "—" : "عام");
  return (
    <div className="space-y-4">
      <PageHeader title="العروض" subtitle="عروض البيع المكمل والبيع الإضافي والترقية التي يقترحها الرد الآلي." />
      <div className="flex justify-end gap-2"><FieldsTemplateButton scope="offer" /><Button onClick={() => setEditing({ active: true, offer_type: "order_addon" })}>عرض جديد</Button></div>
      {editing && <OfferForm value={editing} onDone={() => setEditing(null)} />}
      {!recs.data?.length ? <EmptyState title="لا توجد عروض بعد" hint="أنشئ أول عرض." /> :
        recs.data.map((r) => (
          <Card key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
            <div><p className="font-medium">{r.name} {!r.active && <Badge variant="secondary">غير نشط</Badge>}</p>
              <p className="text-xs text-muted-foreground">{TYPES[r.offer_type] ?? r.offer_type} · يسري على: {nameOf(r.item_id)}</p></div>
            <Button variant="outline" size="sm" onClick={() => setEditing(r)}>تعديل</Button>
          </Card>
        ))}
    </div>
  );
}

function OfferForm({ value, onDone }: { value: Partial<Recommendation>; onDone: () => void }) {
  const s = useScope();
  const items = useQuery(catalogListQuery(s));
  const save = useSaveRecommendation(s); const del = useDeleteRecommendation(s);
  const [v, setV] = useState(value);
  const cf = useCustomFields("offer", value.id);
  const types = Object.entries(TYPES).filter(([k]) => k !== "upgrade" || s.system === "services");
  const submit = () => save.mutate({ id: v.id, name: (v.name ?? "").trim(), offer_type: v.offer_type ?? "order_addon", description: v.description ?? "", item_id: v.item_id ?? null, terms: v.terms ?? "", active: v.active ?? true },
    { onSuccess: async (id) => { try { await cf.persist(id); } catch (e) { toast.error((e as Error).message); return; } toast.success("تم حفظ العرض"); onDone(); }, onError: (e) => toast.error(e.message) });
  return (
    <Card className="space-y-3 p-4">
      <Field label="اسم العرض"><Input value={v.name ?? ""} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
      <Field label="نوع العرض">
        <Select value={v.offer_type ?? "order_addon"} onValueChange={(x) => setV({ ...v, offer_type: x })}><SelectTrigger aria-label="نوع العرض"><SelectValue /></SelectTrigger>
          <SelectContent>{types.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
      </Field>
      <Field label="وصف العرض"><Textarea rows={3} value={v.description ?? ""} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
      <Field label="يسري على">
        <Select value={v.item_id ?? GENERAL} onValueChange={(x) => setV({ ...v, item_id: x === GENERAL ? null : x })}><SelectTrigger aria-label="يسري على"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={GENERAL}>عام</SelectItem>{items.data?.map((i) => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent></Select>
      </Field>
      <Field label="شروطه وقيوده وفلسفته"><Textarea rows={4} value={v.terms ?? ""} onChange={(e) => setV({ ...v, terms: e.target.value })} /></Field>
      {cf.inputs}
      <div className="flex items-center gap-2"><Switch id="offer-active" checked={v.active ?? true} onCheckedChange={(x) => setV({ ...v, active: x })} /><Label htmlFor="offer-active">{v.active ?? true ? "نشط" : "غير نشط"}</Label></div>
      <div className="flex gap-2">
        <Button disabled={save.isPending || (v.name ?? "").trim().length < 2} onClick={submit}>حفظ</Button>
        <Button variant="ghost" onClick={onDone}>إلغاء</Button>
        {v.id && <Button variant="outline" disabled={del.isPending} onClick={() => del.mutate(v.id!, { onSuccess: () => { toast.success("تم الحذف"); onDone(); }, onError: (e) => toast.error(e.message) })}>حذف</Button>}
      </div>
    </Card>
  );
}
