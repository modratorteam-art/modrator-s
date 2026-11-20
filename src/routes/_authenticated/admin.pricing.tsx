import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PRICE_SOURCE, useAddRate, useAdminPricing, useSaveBilling, useSyncNow } from "@/lib/billing";
import { sellRatePerM } from "@/core/billing/pricing";
import { sellUsdPerM, type ModelCost } from "@/core/billing/openai-cost";
import { KEY_LABEL, TEST_LABEL, type KeyTestStatus } from "@/core/billing/openai-keys";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ErrorState, Field, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/admin/pricing")({
  head: () => ({ meta: [{ title: "التسعير — إدارة Modrator" }, { name: "description", content: "هامش الربح وسعر الصرف وأسعار الموديلات ومزامنة التكلفة" }, { property: "og:title", content: "التسعير — إدارة Modrator" }, { property: "og:description", content: "هامش الربح وسعر الصرف وأسعار الموديلات ومزامنة التكلفة" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Pricing,
});

const SYNC: Record<string, string> = { success: "نجحت", failed: "فشلت", skipped: "تخطّي", insufficient_data: "بيانات غير كافية", unavailable: "غير متاح", running: "قيد التشغيل" };
const n4 = (v: number | null | undefined) => (v == null ? "—" : Number(v).toFixed(4));

function nextRun(schedule?: string) {
  if (schedule !== "0 */12 * * *") return null;
  const d = new Date(); const h = d.getUTCHours() < 12 ? 12 : 24;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h)).toISOString();
}

function Pricing() {
  const q = useAdminPricing();
  const save = useSaveBilling();
  const addRate = useAddRate();
  const sync = useSyncNow();
  const [v, setV] = useState<any>({});
  const [enabled, setEnabled] = useState(false);
  const [rate, setRate] = useState({ model: "", input: "", output: "", source: "configured_rate" as "configured_rate" | "estimated", note: "" });
  useEffect(() => {
    const s = q.data?.settings; if (!s) return;
    setEnabled(s.pricing_enabled);
    setV(Object.fromEntries(["margin_percent", "usd_to_egp", "min_deposit_egp", "default_trial_tokens", "hold_input_tokens", "hold_output_tokens", "min_hold_egp", "max_support_percent"].map((k) => [k, String((s as any)[k])])));
  }, [q.data?.settings]);
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const am = d.activeModel;
  const current = d.rates.filter((r) => !r.effective_to);
  const m = Number(v.margin_percent ?? 0), fx = Number(v.usd_to_egp ?? 1);
  const job = d.cron?.job as { schedule: string; active: boolean } | null | undefined;
  const lastHttp = (d.cron?.http ?? [])[0] as { status_code: number | null; created: string; error_msg: string | null } | undefined;
  const rep = d.lastReport?.details as { window?: { start: string; end: string }; models?: ModelCost[]; unattributed?: { lineItem: string; usd: number }[]; issues?: string[] } | null;
  const L: Record<string, string> = { margin_percent: "هامش الربح %", usd_to_egp: "سعر الدولار بالجنيه", min_deposit_egp: "الحد الأدنى للشحن (ج.م)", default_trial_tokens: "رصيد التجربة للحسابات الجديدة (توكن)", hold_input_tokens: "حجز توكنز الإدخال الأقصى", hold_output_tokens: "حجز توكنز الإخراج", min_hold_egp: "أقل مبلغ حجز (ج.م)", max_support_percent: "أقصى نسبة دعم %" };
  return (
    <div className="space-y-4">
      <PageHeader title="التسعير" />

      <Card className="space-y-2 p-4 shadow-sm">
        <p className="font-semibold">حالة مفاتيح OpenAI</p>
        {(["admin", "usage"] as const).map((k) => {
          const r = d.keys.find((x) => x.kind === k);
          return (
            <div key={k} className="flex flex-wrap items-center gap-2 text-sm">
              <span dir="ltr">{KEY_LABEL[k]}</span>
              <Badge variant={r?.enabled ? "default" : "outline"}>{r ? (r.enabled ? "مفعّل" : "معطّل") : "غير محفوظ"}</Badge>
              {r?.last_test_status && <Badge variant={r.last_test_status === "ok" ? "default" : "destructive"}>{TEST_LABEL[r.last_test_status as KeyTestStatus]} · {fmtDate(r.last_test_at)}</Badge>}
            </div>
          );
        })}
        <p className="text-xs text-muted-foreground">المزوّد الفعلي الآن: <span dir="ltr">{am ? `${am.provider} / ${am.model} · transcribe: ${am.transcribeModel || "—"}` : "غير متاح"}</span></p>
        <Link to="/admin/openai" className="text-xs text-link underline">إدارة المفاتيح والنماذج</Link>
      </Card>

      <Card className="space-y-2 p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-semibold">مزامنة التكلفة الفعلية (كل 12 ساعة)</p>
          {d.settings.last_sync_status && <Badge variant={d.settings.last_sync_status === "success" ? "default" : "secondary"}>{SYNC[d.settings.last_sync_status]}</Badge>}
        </div>
        <p className="text-xs text-muted-foreground">الجدولة: {job ? `${job.active ? "مفعّلة" : "موقوفة"} · ${job.schedule} (UTC) · القادمة ${fmtDate(nextRun(job.schedule))}` : "غير موجودة"}
          {lastHttp ? ` · آخر استدعاء: ${fmtDate(lastHttp.created)} → ${lastHttp.status_code ?? lastHttp.error_msg ?? "—"}` : " · لم يُستدعَ المشغل بعد"}</p>
        <p className="text-xs text-muted-foreground">آخر مزامنة ناجحة: {fmtDate(d.settings.last_sync_at)}</p>
        <Button size="sm" variant="outline" disabled={sync.isPending} onClick={() => sync.mutate(undefined, { onSuccess: (r) => toast.message(`نتيجة المزامنة: ${SYNC[r.status]}`, { description: `${r.reason} — حُررت ${r.staleReleased} حجوزات منتهية` }), onError: (e) => toast.error(e.message) })}>مزامنة الآن</Button>
        {!!d.runs.length && (
          <details className="text-xs"><summary className="cursor-pointer">سجل دورات المزامنة</summary>
            {d.runs.map((r) => <p key={r.id} className="border-b py-1">{fmtDate(r.started_at)} · {r.trigger} · {SYNC[r.status]} · {r.period_start?.slice(0, 10)} → {r.period_end?.slice(0, 10)} · {r.error}</p>)}
          </details>
        )}
      </Card>

      <Card className="space-y-2 p-4 shadow-sm">
        <p className="font-semibold">تكلفة فعلية من OpenAI (آخر بيانات مجلوبة)</p>
        {!rep?.models ? <p className="text-sm text-muted-foreground">لا توجد بيانات تكلفة فعلية مجلوبة بعد.</p> : (
          <>
            <p className="text-xs text-muted-foreground">فترة البيانات: {rep.window?.start.slice(0, 10)} → {rep.window?.end.slice(0, 10)} (UTC، أيام مكتملة)</p>
            <div className="overflow-x-auto">
              <table className="w-full text-xs" dir="ltr">
                <thead><tr className="border-b text-muted-foreground"><th className="p-1 text-start">model</th><th>input tok</th><th>output tok</th><th>input $</th><th>output $</th><th>$/M in</th><th>$/M out</th><th>status</th></tr></thead>
                <tbody>{rep.models.map((x) => (
                  <tr key={x.model} className="border-b"><td className="p-1">{x.model}</td><td>{x.inputTokens.toLocaleString()}</td><td>{x.outputTokens.toLocaleString()}</td><td>{n4(x.inputCostUsd)}</td><td>{n4(x.outputCostUsd)}</td><td>{n4(x.inputUsdPerM)}</td><td>{n4(x.outputUsdPerM)}</td>
                    <td dir="rtl">{x.valid ? "معتمد" : x.issues.join("، ")}</td></tr>
                ))}</tbody>
              </table>
            </div>
            {!!rep.unattributed?.length && <p className="text-xs text-destructive">تكاليف غير قابلة للتحديد: {rep.unattributed.map((u) => `${u.lineItem} ($${n4(u.usd)})`).join(" · ")}</p>}
            {!!rep.issues?.length && <p className="text-xs text-destructive">{rep.issues.join(" · ")}</p>}
          </>
        )}
      </Card>

      <Card className="space-y-3 p-4 shadow-sm">
        <p className="font-semibold">الإعدادات المركزية</p>
        <label className="flex items-center gap-2 text-sm"><Switch checked={enabled} onCheckedChange={setEnabled} /> تفعيل التسعير المدفوع</label>
        <div className="grid gap-2 md:grid-cols-2">
          {Object.keys(L).map((k) => <Field key={k} label={L[k]!}><Input type="number" step="any" dir="ltr" value={v[k] ?? ""} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></Field>)}
        </div>
        <p className="text-xs text-muted-foreground">سعر الصرف آخر تحديث: {fmtDate(d.settings.updated_at)} — يُعدَّل يدويًا فقط.</p>
        <Button disabled={save.isPending} onClick={() => save.mutate({
          pricing_enabled: enabled, margin_percent: Number(v.margin_percent), usd_to_egp: Number(v.usd_to_egp), min_deposit_egp: Number(v.min_deposit_egp),
          default_trial_tokens: Math.round(Number(v.default_trial_tokens)), hold_input_tokens: Math.round(Number(v.hold_input_tokens)), hold_output_tokens: Math.round(Number(v.hold_output_tokens)),
          min_hold_egp: Number(v.min_hold_egp), max_support_percent: Number(v.max_support_percent),
        }, { onSuccess: () => toast.success("تم الحفظ — يُطبَّق على العمليات اللاحقة فقط"), onError: (e) => toast.error(e.message) })}>حفظ الإعدادات</Button>
      </Card>

      <Card className="space-y-3 p-4 shadow-sm">
        <p className="font-semibold">الأسعار المعتمدة حاليًا (تكلفة → سعر بيع)</p>
        {!current.length && <p className="text-sm text-destructive">لا يوجد سعر معتمد؛ العمليات لن تُحتسب حتى يُعتمد سعر.</p>}
        {current.map((r) => (
          <div key={r.id} className="space-y-1 border-b pb-2 text-sm">
            <p dir="ltr" className="font-medium">{r.provider} / {r.model} {am && am.provider === r.provider && (am.model === r.model || am.transcribeModel === r.model) && <Badge className="ms-1">مستخدم الآن</Badge>}</p>
            <p>إدخال: تكلفة <span dir="ltr">${n4(Number(r.input_usd_per_m))}/M</span> → بيع <span dir="ltr">${n4(sellUsdPerM(Number(r.input_usd_per_m), m))}/M</span> → <strong dir="ltr">{sellRatePerM(Number(r.input_usd_per_m), m, fx).toFixed(2)} ج.م/M</strong></p>
            <p>إخراج: تكلفة <span dir="ltr">${n4(Number(r.output_usd_per_m))}/M</span> → بيع <span dir="ltr">${n4(sellUsdPerM(Number(r.output_usd_per_m), m))}/M</span> → <strong dir="ltr">{sellRatePerM(Number(r.output_usd_per_m), m, fx).toFixed(2)} ج.م/M</strong></p>
            <p className="text-xs text-muted-foreground">نوع التكلفة: {PRICE_SOURCE[r.price_source]} · ساري منذ {fmtDate(r.effective_from)} · سعر البيع محسوب داخليًا</p>
          </div>
        ))}
        <form className="grid gap-2 md:grid-cols-2" onSubmit={(e) => {
          e.preventDefault();
          if (!am) { toast.error("لا يوجد مزود تشغيل"); return; }
          addRate.mutate({ provider: am.provider, model: rate.model || am.model, input_usd_per_m: Number(rate.input), output_usd_per_m: Number(rate.output), price_source: rate.source, note: rate.note || null },
            { onSuccess: () => { toast.success("تم اعتماد السعر الجديد (القديم مؤرشف)"); setRate({ ...rate, input: "", output: "", note: "" }); }, onError: (er) => toast.error(er.message) });
        }}>
          <p className="text-xs text-muted-foreground md:col-span-2">سعر يدوي من الأدمن (لا يُعرض كتكلفة فعلية). يُستخدم مثلًا لنموذج التفريغ الذي لا تظهر توكنزه في واجهة استخدام المحادثات.</p>
          <Field label="النموذج"><select className="w-full rounded-md border bg-background px-2 py-2 text-sm" dir="ltr" value={rate.model || am?.model || ""} onChange={(e) => setRate({ ...rate, model: e.target.value })}>
            {am && <option value={am.model}>{am.model}</option>}{am?.transcribeModel && <option value={am.transcribeModel}>{am.transcribeModel}</option>}
          </select></Field>
          <Field label="نوع السعر">
            <select className="w-full rounded-md border bg-background px-2 py-2 text-sm" value={rate.source} onChange={(e) => setRate({ ...rate, source: e.target.value as "configured_rate" })}>
              <option value="configured_rate">سعر معتمد من الأدمن</option><option value="estimated">تقديري</option>
            </select>
          </Field>
          <Field label="تكلفة الإدخال $ لكل مليون توكن"><Input required type="number" step="any" min="0" dir="ltr" value={rate.input} onChange={(e) => setRate({ ...rate, input: e.target.value })} /></Field>
          <Field label="تكلفة الإخراج $ لكل مليون توكن"><Input required type="number" step="any" min="0" dir="ltr" value={rate.output} onChange={(e) => setRate({ ...rate, output: e.target.value })} /></Field>
          <Field label="ملاحظة"><Input value={rate.note} onChange={(e) => setRate({ ...rate, note: e.target.value })} /></Field>
          <Button type="submit" disabled={addRate.isPending} className="md:col-span-2">اعتماد سعر يدوي</Button>
        </form>
        <details className="text-xs"><summary className="cursor-pointer">الأسعار السابقة وسجل التغييرات</summary>
          {d.rates.map((r) => <p key={r.id} className="border-b py-1" dir="ltr">{r.provider}/{r.model} · in ${n4(Number(r.input_usd_per_m))} · out ${n4(Number(r.output_usd_per_m))} · {r.price_source} · {fmtDate(r.effective_from)} → {r.effective_to ? fmtDate(r.effective_to) : "current"} {r.note ? `· ${r.note}` : ""}</p>)}
        </details>
      </Card>
    </div>
  );
}
