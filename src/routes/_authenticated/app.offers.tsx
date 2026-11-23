import { useCustomFields, FieldsTemplateButton } from "@/components/app/dynamic-fields";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader, LoadingState, ErrorState, EmptyState } from "@/components/app/states";
import { FullScreenForm, FormSection, FieldLabel, useFormSections } from "@/components/app/form-shell";
import { Tag, MessageSquareText, Target, ScrollText, SlidersHorizontal } from "lucide-react";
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
  const sec = useFormSections();
  const types = Object.entries(TYPES).filter(([k]) => k !== "upgrade" || s.system === "services");
  const submit = () => {
    const name = (v.name ?? "").trim();
    if (name.length < 2) { sec.open("بيانات العرض"); toast.error("اكتب اسمًا واضحًا للعرض"); return; }
    save.mutate({ id: v.id, name, offer_type: v.offer_type ?? "order_addon", description: v.description ?? "", item_id: v.item_id ?? null, terms: v.terms ?? "", active: v.active ?? true },
      { onSuccess: async (id) => { try { await cf.persist(id); } catch (e) { toast.error((e as Error).message); return; } toast.success("تم حفظ العرض"); onDone(); }, onError: (e) => toast.error(e.message) });
  };
  const active = v.active ?? true;
  const footer = (
    <>
      <Button disabled={save.isPending} onClick={submit}>حفظ العرض</Button>
      <Button variant="outline" onClick={onDone}>إلغاء</Button>
      {v.id && <Button variant="ghost" className="text-destructive hover:text-destructive" disabled={del.isPending} onClick={() => del.mutate(v.id!, { onSuccess: () => { toast.success("تم الحذف"); onDone(); }, onError: (e) => toast.error(e.message) })}>حذف</Button>}
      <div className="ms-auto flex items-center gap-2 rounded-lg border border-border px-3 py-1.5">
        <Switch id="offer-active" checked={active} onCheckedChange={(x) => setV({ ...v, active: x })} />
        <Label htmlFor="offer-active" className="cursor-pointer">{active ? "نشط" : "غير نشط"}</Label>
      </div>
    </>
  );
  return (
    <FullScreenForm title={v.id ? "تعديل العرض" : "عرض جديد"} subtitle="عرض يقترحه الرد الآلي على العميل" onClose={onDone} footer={footer} sections={sec}>
      <FormSection tone="title" icon={Tag} title="بيانات العرض" plain required filled={(v.name ?? "").trim().length >= 2}>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1.5"><FieldLabel>اسم العرض</FieldLabel><Input value={v.name ?? ""} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="مثال: خصم على القطعة الثانية" /></label>
          <div className="space-y-1.5"><FieldLabel>نوع العرض</FieldLabel>
            <Select value={v.offer_type ?? "order_addon"} onValueChange={(x) => setV({ ...v, offer_type: x })}><SelectTrigger aria-label="نوع العرض"><SelectValue /></SelectTrigger>
              <SelectContent>{types.map(([k, l]) => <SelectItem key={k} value={k}>{l}</SelectItem>)}</SelectContent></Select>
          </div>
        </div>
      </FormSection>
      <FormSection tone="do" icon={MessageSquareText} title="وصف العرض" filled={!!(v.description ?? "").trim()}>
        <Textarea aria-label="وصف العرض" rows={4} value={v.description ?? ""} onChange={(e) => setV({ ...v, description: e.target.value })} />
      </FormSection>
      <FormSection tone="scope" icon={Target} title="يسري على" filled={v.item_id != null}>
        <Select value={v.item_id ?? GENERAL} onValueChange={(x) => setV({ ...v, item_id: x === GENERAL ? null : x })}><SelectTrigger aria-label="يسري على"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={GENERAL}>عام</SelectItem>{items.data?.map((i) => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}</SelectContent></Select>
      </FormSection>
      <FormSection tone="extra" icon={ScrollText} title="شروطه وقيوده وفلسفته" filled={!!(v.terms ?? "").trim()}>
        <Textarea aria-label="شروطه وقيوده وفلسفته" rows={5} value={v.terms ?? ""} onChange={(e) => setV({ ...v, terms: e.target.value })} />
      </FormSection>
      {cf.inputs && <FormSection tone="info" icon={SlidersHorizontal} title="خانات إضافية">{cf.inputs}</FormSection>}
    </FullScreenForm>
  );
}
