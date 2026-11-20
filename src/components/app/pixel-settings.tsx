// Settings section: connect the store's own Meta pixel so placed / delivered / returned orders reach Meta ads.
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AccordionBox } from "@/components/app/accordion-box";
import { Field, LoadingState, ErrorState } from "@/components/app/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useScope } from "@/lib/scope";
import { fmtDate } from "@/lib/format";
import { useFlushPixel, usePixelSettings, useSavePixel } from "@/lib/pixel";

const KIND: Record<string, string> = { placed: "طلب جديد (Purchase)", delivered: "تم التسليم", returned: "مرتجع" };
const STATUS: Record<string, { label: string; variant: "secondary" | "outline" | "destructive" }> = {
  pending: { label: "في الانتظار", variant: "outline" }, sent: { label: "اتبعت", variant: "secondary" },
  failed: { label: "فشل", variant: "destructive" }, skipped: { label: "اتخطّى", variant: "outline" },
};

export function PixelSettings() {
  const s = useScope();
  const canEdit = s.role === "owner" || s.role === "admin";
  const q = usePixelSettings(s);
  const save = useSavePixel(s);
  const flush = useFlushPixel(s);
  const [v, setV] = useState({ pixelId: "", token: "", test: "", enabled: false });
  useEffect(() => { if (q.data) setV({ pixelId: q.data.pixelId, token: "", test: q.data.testEventCode, enabled: q.data.enabled }); }, [q.data]);

  if (s.system !== "ecommerce") return null;
  const submit = () => save.mutate(
    { pixelId: v.pixelId.trim(), enabled: v.enabled, testEventCode: v.test.trim(), ...(v.token.trim() ? { token: v.token.trim() } : {}) },
    { onSuccess: () => { toast.success("تم حفظ ربط البيكسل"); setV((x) => ({ ...x, token: "" })); }, onError: (e) => toast.error(e.message) },
  );

  return (
    <AccordionBox title="ربط بيكسل ميتا (للإعلانات)">
      <p className="text-sm text-muted-foreground">
        الطلبات بتتبعت لبيكسل ميتا تلقائي عشان الإعلانات تتعلم: الطلب الجديد كـ«شراء»، والتسليم والمرتجع كأحداث إضافية. رقم التليفون والاسم بيتبعتوا مشفّرين، والطلبات التجريبية مش بتتبعت.
      </p>
      {q.isLoading ? <LoadingState rows={2} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <>
          <Field label="رقم البيكسل (Pixel / Dataset ID)"><Input dir="ltr" inputMode="numeric" disabled={!canEdit} value={v.pixelId} onChange={(e) => setV({ ...v, pixelId: e.target.value })} /></Field>
          <Field label={q.data?.tokenLast4 ? `مفتاح Conversions API (محفوظ، ينتهي بـ ${q.data.tokenLast4} — اكتب جديد لتغييره)` : "مفتاح Conversions API"}>
            <Input dir="ltr" type="password" autoComplete="off" disabled={!canEdit} value={v.token} onChange={(e) => setV({ ...v, token: e.target.value })} placeholder="EAA..." />
          </Field>
          <p className="text-xs text-muted-foreground">من Events Manager ← البيكسل ← الإعدادات ← Conversions API ← «إنشاء رمز وصول».</p>
          <Field label="كود الاختبار (اختياري — لتجربة الأحداث في Test Events)"><Input dir="ltr" disabled={!canEdit} value={v.test} onChange={(e) => setV({ ...v, test: e.target.value })} placeholder="TEST12345" /></Field>
          <p className="text-xs text-muted-foreground">امسح كود الاختبار بعد التجربة، عشان الأحداث تتحسب في الإعلانات الحقيقية.</p>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>تفعيل الإرسال لميتا</span>
            <Switch disabled={!canEdit} checked={v.enabled} onCheckedChange={(x) => setV({ ...v, enabled: x })} />
          </label>
          {canEdit && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={save.isPending || !v.pixelId.trim()} onClick={submit}>{save.isPending ? "جارٍ التحقق…" : "حفظ"}</Button>
              {q.data?.enabled && (
                <Button size="sm" variant="outline" disabled={flush.isPending} onClick={() => flush.mutate(undefined, {
                  onSuccess: (r) => toast.success(`اتبعت ${r.sent} · فشل ${r.failed} · اتخطّى ${r.skipped}`), onError: (e) => toast.error(e.message),
                })}>إرسال المنتظر الآن</Button>
              )}
            </div>
          )}
          <p className="text-xs text-muted-foreground">لازم تكون قابل شروط ميتا لأدوات الأعمال، وتعرّف عملاءك إن بيانات الطلب بتتشارك مع ميتا لقياس الإعلانات.</p>

          {!!q.data?.events.length && (
            <div className="space-y-1 border-t pt-3">
              <p className="text-sm font-medium">آخر الأحداث</p>
              {q.data.events.map((e) => (
                <div key={e.id} className="space-y-0.5 rounded-md bg-muted/50 px-2 py-1 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span>{KIND[e.kind] ?? e.kind} · <span dir="ltr">{e.reference ?? "—"}</span></span>
                    <Badge variant={STATUS[e.status]?.variant ?? "outline"}>{STATUS[e.status]?.label ?? e.status}</Badge>
                  </div>
                  <p className="text-muted-foreground">{fmtDate(e.at)}{e.error && e.status !== "sent" ? ` · ${e.error}` : ""}</p>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </AccordionBox>
  );
}
