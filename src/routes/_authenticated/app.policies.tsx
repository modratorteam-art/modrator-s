import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { PageHeader, LoadingState, ErrorState, Confirm } from "@/components/app/states";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { FullScreenForm, FormSection } from "@/components/app/form-shell";
import { FileText, Power } from "lucide-react";
import { useScope } from "@/lib/scope";
import { policiesQuery, useSavePolicy, useDeletePolicy, shippingRatesQuery, useSaveShippingRate, useDeleteShippingRate, type Policy, type ShippingRate } from "@/lib/policies";
import { Input } from "@/components/ui/input";
import { policiesFor, type PolicyDef } from "@/core/policies";
import { settingsQuery, useSaveSettings } from "@/lib/operations";

const TITLE = "السياسات — Modrator";
const DESC = "سياسات الحساب التي يعتمد عليها الرد الآلي حسب نوع النشاط";

export const Route = createFileRoute("/_authenticated/app/policies")({
  head: () => ({ meta: [
    { title: TITLE }, { name: "description", content: DESC },
    { property: "og:title", content: TITLE }, { property: "og:description", content: DESC },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" },
  ] }),
  component: PoliciesPage,
});

function PoliciesPage() {
  const s = useScope();
  const q = useQuery(policiesQuery(s));
  return (
    <div className="space-y-4">
      <PageHeader title="السياسات" subtitle="تظهر هنا السياسات الخاصة بنوع حسابك فقط، ويستخدمها الرد الآلي عند سؤال العميل عنها." />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} /> :
        policiesFor(s.system).map((d) => <PolicyEditor key={d.key} def={d} row={q.data?.find((p) => p.policy_key === d.key)} />)}
      {s.system === "ecommerce" && <ShippingRates />}
    </div>
  );
}

function PolicyEditor({ def, row }: { def: PolicyDef; row: Policy | undefined }) {
  const [open, setOpen] = useState(false);
  const text = row?.content?.trim() ?? "";
  return (
    <Card className="space-y-3 border border-border p-4 shadow-soft">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{def.title}</h2>
            {!text ? <Badge variant="outline">لم تُكتب بعد</Badge> : row?.active ? <Badge variant="secondary">مفعّلة</Badge> : <Badge variant="outline">موقوفة</Badge>}
          </div>
          <p className="text-xs text-muted-foreground">{def.hint}</p>
        </div>
        <Button size="sm" variant={text ? "outline" : "default"} onClick={() => setOpen(true)}>{text ? "تعديل" : "كتابة السياسة"}</Button>
      </div>
      {text && <p className="line-clamp-3 whitespace-pre-wrap rounded-lg bg-muted px-3 py-2 text-sm text-foreground">{text}</p>}
      {open && <PolicyForm def={def} row={row} onClose={() => setOpen(false)} />}
    </Card>
  );
}

function PolicyForm({ def, row, onClose }: { def: PolicyDef; row: Policy | undefined; onClose: () => void }) {
  const s = useScope();
  const save = useSavePolicy(s);
  const del = useDeletePolicy(s);
  const [content, setContent] = useState(row?.content ?? "");
  const [active, setActive] = useState(row?.active ?? true);
  const footer = (
    <>
      <Button disabled={save.isPending} onClick={() => save.mutate({ policy_key: def.key, title: def.title, content, active }, { onSuccess: () => { toast.success("تم حفظ السياسة"); onClose(); }, onError: (e) => toast.error(e.message) })}>حفظ السياسة</Button>
      <Button variant="outline" onClick={onClose}>إلغاء</Button>
      {content && <Button variant="ghost" onClick={() => setContent("")}>تفريغ النص</Button>}
      {row && <Confirm destructive confirmLabel="حذف نهائي" title={`حذف «${def.title}» نهائيًا؟`}
        description="سيُحذف نص السياسة ولن يستخدمه الرد الآلي بعد الآن. لا يمكن التراجع عن هذا."
        onConfirm={() => del.mutate(row.id, { onSuccess: () => { toast.success("تم حذف السياسة"); onClose(); }, onError: (e) => toast.error(e.message) })}
        trigger={<Button variant="ghost" className="text-destructive hover:text-destructive" disabled={del.isPending}>حذف السياسة</Button>} />}
    </>
  );
  return (
    <FullScreenForm title={def.title} subtitle={def.hint} onClose={onClose} footer={footer}>
      <FormSection tone="do" icon={FileText} title="نص السياسة" filled={!!content.trim()}>
        <Textarea aria-label={def.title} rows={14} value={content} onChange={(e) => setContent(e.target.value)} placeholder="اكتب نص السياسة كما تريد أن يعرفه العميل" />
      </FormSection>
      <FormSection tone="scope" icon={Power} title="الحالة"
        aside={<div className="flex items-center gap-2"><Label htmlFor={`a-${def.key}`} className="cursor-pointer">{active ? "مفعّلة" : "موقوفة"}</Label><Switch id={`a-${def.key}`} checked={active} onCheckedChange={setActive} /></div>}>
        <p className="text-sm text-muted-foreground">{active ? "سيستخدم الرد الآلي هذه السياسة." : "لن يستخدم الرد الآلي هذه السياسة حتى تفعّلها."}</p>
      </FormSection>
    </FullScreenForm>
  );
}

function ShippingRates() {
  const s = useScope();
  const q = useQuery(shippingRatesQuery(s));
  const save = useSaveShippingRate(s);
  const [region, setRegion] = useState(""); const [price, setPrice] = useState("");
  const n = Number(price);
  return (
    <Card className="space-y-3 p-4">
      <div><h2 className="font-semibold">أسعار الشحن</h2><p className="text-xs text-muted-foreground">أضف كل منطقة وسعر الشحن لها، ويستخدمها الرد الآلي عند السؤال عن الشحن.</p></div>
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} /> : !q.data?.length ? <p className="text-sm text-muted-foreground">لا توجد مناطق بعد.</p> :
        q.data.map((r) => <RateRow key={r.id} r={r} />)}
      <form className="grid grid-cols-[1fr_7rem_auto] gap-2" onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ region: region.trim(), price: n }, { onSuccess: () => { setRegion(""); setPrice(""); toast.success("تمت إضافة المنطقة"); }, onError: (er) => toast.error(er.message) });
      }}>
        <Input aria-label="المنطقة" placeholder="المنطقة (مثال: القاهرة)" value={region} onChange={(e) => setRegion(e.target.value)} />
        <Input aria-label="سعر الشحن" placeholder="السعر" dir="ltr" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        <Button type="submit" disabled={save.isPending || region.trim().length < 2 || price.trim() === "" || Number.isNaN(n) || n < 0}>إضافة</Button>
      </form>
      <DefaultShippingFee />
    </Card>
  );
}

/** Fee used for governorates without their own row; empty = such orders go to a staff member. */
function DefaultShippingFee() {
  const s = useScope();
  const q = useQuery(settingsQuery(s));
  const save = useSaveSettings(s);
  const [v, setV] = useState<string | null>(null);
  const current = q.data?.default_shipping_fee;
  const value = v ?? (current != null ? String(current) : "");
  const n = Number(value);
  const bad = value.trim() !== "" && (Number.isNaN(n) || n < 0);
  return (
    <form className="space-y-1 border-t pt-3" onSubmit={(e) => {
      e.preventDefault();
      save.mutate({ default_shipping_fee: value.trim() === "" ? null : n }, { onSuccess: () => { setV(null); toast.success("تم حفظ سعر الشحن الافتراضي"); }, onError: (er) => toast.error(er.message) });
    }}>
      <Label htmlFor="default-ship">سعر الشحن الافتراضي</Label>
      <p className="text-xs text-muted-foreground">يُستخدم لأي محافظة غير موجودة في القائمة. اتركه فارغًا ليُحوَّل الطلب لموظف بدلًا من تخمين السعر.</p>
      <div className="grid grid-cols-[7rem_auto] gap-2">
        <Input id="default-ship" dir="ltr" inputMode="decimal" placeholder="—" value={value} onChange={(e) => setV(e.target.value)} />
        <Button type="submit" variant="outline" disabled={save.isPending || bad || v === null}>حفظ</Button>
      </div>
    </form>
  );
}

function RateRow({ r }: { r: ShippingRate }) {
  const s = useScope();
  const save = useSaveShippingRate(s); const del = useDeleteShippingRate(s);
  const [edit, setEdit] = useState<{ region: string; price: string } | null>(null);
  if (edit) {
    const n = Number(edit.price);
    return (
      <form className="grid grid-cols-[1fr_7rem_auto_auto] gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate({ id: r.id, region: edit.region.trim(), price: n }, { onSuccess: () => { setEdit(null); toast.success("تم الحفظ"); }, onError: (er) => toast.error(er.message) }); }}>
        <Input aria-label="المنطقة" value={edit.region} onChange={(e) => setEdit({ ...edit, region: e.target.value })} />
        <Input aria-label="سعر الشحن" dir="ltr" inputMode="decimal" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} />
        <Button size="sm" type="submit" disabled={save.isPending || edit.region.trim().length < 2 || edit.price.trim() === "" || Number.isNaN(n) || n < 0}>حفظ</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => setEdit(null)}>إلغاء</Button>
      </form>
    );
  }
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
      <span><strong>{r.region}</strong> · {r.price} جنيه</span>
      <span className="flex">
        <Button size="sm" variant="ghost" onClick={() => setEdit({ region: r.region, price: String(r.price) })}>تعديل</Button>
        <Confirm destructive confirmLabel="حذف" title={`حذف منطقة «${r.region}»؟`} onConfirm={() => del.mutate(r.id, { onSuccess: () => toast.success("تم الحذف"), onError: (er) => toast.error(er.message) })}
          trigger={<Button size="sm" variant="ghost" disabled={del.isPending}>حذف</Button>} />
      </span>
    </div>
  );
}
