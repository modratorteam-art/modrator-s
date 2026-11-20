import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useDeleteMetaSecret, useMetaSettings, useSaveMessengerSettings, useSyncMetaBaseUrl, useSaveWhatsAppSettings, useTestMessenger, useTestWhatsApp, useTestWhatsAppWebhook } from "@/lib/meta";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { META_ERROR_LABEL, isCapturableBase } from "@/core/channels/meta";
import { ErrorState, Field, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/admin/meta")({
  head: () => ({
    meta: [
      { title: "مركز تحكم Meta — إدارة Modrator" },
      { name: "description", content: "إدارة ربط Facebook Messenger وWhatsApp Cloud API بأمان من لوحة مدير المنصة" },
      { property: "og:title", content: "مركز تحكم Meta — إدارة Modrator" },
      { property: "og:description", content: "إدارة ربط Facebook Messenger وWhatsApp Cloud API بأمان من لوحة مدير المنصة" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MetaSettings,
});

type Slot = "appSecret" | "verifyToken" | "waToken" | "waVerify";
type Status = { set: boolean; source: "db" | "env" | null; last4: string | null; updatedAt: string | null };

function CopyRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="flex items-center gap-2">
        <code className="block flex-1 break-all rounded bg-muted p-2 text-xs" dir="ltr">{value}</code>
        <Button type="button" size="sm" variant="outline" onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("تم النسخ"), () => toast.error("تعذر النسخ"))}>نسخ</Button>
      </div>
    </div>
  );
}

/** Write-only secret field: never prefilled, no autocomplete, value lives only in component state until save. */
function SecretField({ label, slot, status, value, onChange }: { label: string; slot: Slot; status: Status; value: string; onChange: (v: string) => void }) {
  const del = useDeleteMetaSecret();
  return (
    <Field label={label}>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Badge variant={status.set ? "default" : "destructive"}>
            {status.set ? (status.source === "db" ? `مضبوط •••••••• ${status.last4 ?? ""}` : "مضبوط من متغيرات البيئة") : "غير مضبوط"}
          </Badge>
          {status.updatedAt && <span className="text-muted-foreground">آخر تحديث {fmtDate(status.updatedAt)}</span>}
          {status.source === "db" && (
            <Button type="button" size="sm" variant="ghost" className="h-6 text-destructive" disabled={del.isPending}
              onClick={() => { if (confirm(`حذف ${label}؟`)) del.mutate(slot, { onSuccess: () => toast.success("تم الحذف"), onError: (e) => toast.error(e.message) }); }}>حذف</Button>
          )}
        </div>
        <Input type="password" dir="ltr" autoComplete="new-password" autoCorrect="off" autoCapitalize="off" spellCheck={false} data-lpignore="true" data-1p-ignore
          name={`meta-${slot}-${Math.random().toString(36).slice(2)}`} placeholder={status.set ? "اتركه فارغاً للإبقاء على الحالي" : "أدخل القيمة"}
          value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      </div>
    </Field>
  );
}

function TestResult({ r }: { r: { ok: boolean; message: string } | undefined }) {
  if (!r) return null;
  return <p className={`text-sm ${r.ok ? "text-brand" : "text-destructive"}`}>{r.ok ? "✓ " : "✗ "}{r.message}</p>;
}

function MetaSettings() {
  const q = useMetaSettings();
  const saveM = useSaveMessengerSettings(), saveW = useSaveWhatsAppSettings();
  const testM = useTestMessenger(), testW = useTestWhatsApp();
  const [m, setM] = useState({ appId: "", graphVersion: "v21.0", publicBaseUrl: "", appSecret: "", verifyToken: "" });
  const [w, setW] = useState({ configId: "", phoneNumberId: "", wabaId: "", accessToken: "", verifyToken: "" });
  const sync = useSyncMetaBaseUrl();
  const captured = useRef(false);
  useEffect(() => {
    if (!q.data) return;
    setM((p) => ({ ...p, appId: q.data.appId, graphVersion: q.data.graphVersion, publicBaseUrl: q.data.publicBaseUrl || window.location.origin }));
    setW((p) => ({ ...p, configId: q.data.waConfigId, phoneNumberId: q.data.waPhoneNumberId, wabaId: q.data.waWabaId }));
  }, [q.data]);
  // Capture the site the admin is on as the platform address (and re-point Meta webhooks) once per visit.
  useEffect(() => {
    if (!q.data || captured.current) return;
    captured.current = true;
    const here = window.location.origin;
    if (!isCapturableBase(here) || here === q.data.publicBaseUrl.replace(/\/+$/, "")) return;
    sync.mutate({ origin: here }, {
      onSuccess: (r) => { if (r.changed) { setM((p) => ({ ...p, publicBaseUrl: r.base ?? p.publicBaseUrl })); toast.success(`تم اعتماد رابط هذا الموقع تلقائيًا: ${r.base}`, { description: r.notes.join(" • ") || undefined }); } },
      onError: (e) => toast.error(e.message),
    });
  }, [q.data]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const base = m.publicBaseUrl.replace(/\/+$/, "");
  const S = q.data.secrets;
  const opt = (s: string) => (s.trim() ? s.trim() : undefined);

  return (
    <div className="space-y-4">
      <PageHeader title="مركز تحكم تطبيقات Meta" />
      {!q.data.encReady && <Card className="p-4 text-sm text-destructive">مفتاح التشفير على الخادم غير مضبوط؛ لا يمكن حفظ الأسرار.</Card>}

      <Card className="space-y-3 p-4 shadow-sm">
        <p className="font-semibold">Facebook Messenger</p>
        <form autoComplete="off" className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          saveM.mutate({ appId: m.appId, graphVersion: m.graphVersion, publicBaseUrl: m.publicBaseUrl, appSecret: opt(m.appSecret), verifyToken: opt(m.verifyToken) },
            { onSuccess: () => { setM((p) => ({ ...p, appSecret: "", verifyToken: "" })); toast.success("تم حفظ إعدادات Messenger"); }, onError: (er) => toast.error(er.message) });
        }}>
          <Field label="App ID"><Input dir="ltr" autoComplete="off" value={m.appId} onChange={(e) => setM({ ...m, appId: e.target.value })} /></Field>
          <SecretField label="App Secret" slot="appSecret" status={S.appSecret} value={m.appSecret} onChange={(v) => setM({ ...m, appSecret: v })} />
          <SecretField label="Verify Token" slot="verifyToken" status={S.verifyToken} value={m.verifyToken} onChange={(v) => setM({ ...m, verifyToken: v })} />
          <Field label="نسخة Graph API"><Input dir="ltr" autoComplete="off" value={m.graphVersion} onChange={(e) => setM({ ...m, graphVersion: e.target.value })} /></Field>
          <Field label="رابط المنصة لـ Webhooks وOAuth (يُلتقط تلقائيًا من الموقع الذي تفتح منه هذه الصفحة)"><Input dir="ltr" autoComplete="off" value={m.publicBaseUrl} onChange={(e) => setM({ ...m, publicBaseUrl: e.target.value })} /></Field>
          {q.data.publicBaseUrl && m.publicBaseUrl.replace(/\/+$/, "") !== q.data.publicBaseUrl.replace(/\/+$/, "") && (
            <p className="text-xs text-destructive">بعد الحفظ استخدم «اعتماد رابط هذا الموقع» ليتم تحديث روابط Webhooks في Meta تلقائيًا.</p>
          )}
          <div className="space-y-1 rounded-lg bg-muted p-3 text-xs">
            <p>هذا الموقع: <span dir="ltr" className="font-medium">{typeof window !== "undefined" ? window.location.origin : ""}</span></p>
            <Button type="button" size="sm" variant="outline" disabled={sync.isPending}
              onClick={() => sync.mutate({ origin: window.location.origin, force: true }, {
                onSuccess: (r) => { if (r.base) setM((p) => ({ ...p, publicBaseUrl: r.base! })); (r.base ? toast.success : toast.error)(r.base ? `الرابط المعتمد: ${r.base}` : "تعذر الاعتماد", { description: r.notes.join(" • ") || undefined }); },
                onError: (e) => toast.error(e.message),
              })}>{sync.isPending ? "جارٍ الاعتماد…" : "اعتماد رابط هذا الموقع وتحديث Meta"}</Button>
            {sync.data?.notes.length ? <ul className="space-y-0.5 text-muted-foreground">{sync.data.notes.map((n) => <li key={n}>• {n}</li>)}</ul> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saveM.isPending}>حفظ Messenger</Button>
            <Button type="button" variant="outline" disabled={testM.isPending} onClick={() => testM.mutate()}>فحص الاتصال والتحقق</Button>
          </div>
          <TestResult r={testM.data} />
        </form>
        <CopyRow label="OAuth Redirect URI (Facebook Login → Valid OAuth Redirect URIs)" value={`${base}${q.data.callbackPath}`} />
        <CopyRow label="Webhook Callback URL (Messenger → Webhooks)" value={`${base}${q.data.webhookPath}`} />
      </Card>

      <Card className="space-y-3 p-4 shadow-sm">
        <p className="font-semibold">WhatsApp Cloud API</p>
        <form autoComplete="off" className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          saveW.mutate({ configId: w.configId, phoneNumberId: w.phoneNumberId, wabaId: w.wabaId, accessToken: opt(w.accessToken), verifyToken: opt(w.verifyToken) },
            { onSuccess: () => { setW((p) => ({ ...p, accessToken: "", verifyToken: "" })); toast.success("تم حفظ إعدادات واتساب"); }, onError: (er) => toast.error(er.message) });
        }}>
          <p className="text-xs text-muted-foreground">يستخدم نفس App ID وApp Secret الخاصين بـ Messenger. المستخدمون يربطون أرقامهم بأنفسهم بزر «ربط واتساب» — لا تحتاج إدخال أرقامهم هنا.</p>
          <Field label="Embedded Signup Configuration ID"><Input dir="ltr" autoComplete="off" value={w.configId} onChange={(e) => setW({ ...w, configId: e.target.value })} /></Field>
          <SecretField label="Verify Token (Webhook)" slot="waVerify" status={S.waVerify} value={w.verifyToken} onChange={(v) => setW({ ...w, verifyToken: v })} />
          <p className="pt-2 text-xs font-medium text-muted-foreground">رقم احتياطي قديم (اختياري)</p>
          <Field label="Phone Number ID"><Input dir="ltr" autoComplete="off" value={w.phoneNumberId} onChange={(e) => setW({ ...w, phoneNumberId: e.target.value })} /></Field>
          <Field label="WABA ID"><Input dir="ltr" autoComplete="off" value={w.wabaId} onChange={(e) => setW({ ...w, wabaId: e.target.value })} /></Field>
          <SecretField label="Permanent Access Token" slot="waToken" status={S.waToken} value={w.accessToken} onChange={(v) => setW({ ...w, accessToken: v })} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saveW.isPending}>حفظ واتساب</Button>
            <Button type="button" variant="outline" disabled={testW.isPending} onClick={() => testW.mutate()}>اختبار اتصال واتساب</Button>
          </div>
          <TestResult r={testW.data} />
        </form>
        <WaStatus d={q.data} />
        <CopyRow label="Webhook Callback URL (WhatsApp → Configuration)" value={`${base}${q.data.waWebhookPath}`} />
        <WebhookTest d={q.data} />
      </Card>

      <Card className="space-y-3 p-4 shadow-sm">
        <p className="font-semibold">روابط الخصوصية المطلوبة من Meta</p>
        <p className="text-xs text-muted-foreground">ضعها في Meta Developers ← App settings ← Advanced / Facebook Login for Business ← Settings. الطلبات يتم التحقق من توقيعها بـ App Secret.</p>
        <CopyRow label="Deauthorize Callback URL" value={`${base}${q.data.deauthorizePath}`} />
        <CopyRow label="Data Deletion Request URL" value={`${base}${q.data.dataDeletionPath}`} />
      </Card>

      <OAuthAttempts items={q.data.oauthAttempts} />

      <Card className="space-y-2 p-4 shadow-sm">
        <p className="font-semibold">سجل تدقيق إعدادات Meta</p>
        {q.data.audit.length === 0 ? <p className="text-xs text-muted-foreground">لا توجد تعديلات مسجلة بعد.</p> : (
          <ul className="space-y-1 text-xs">
            {q.data.audit.map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 border-b py-1 last:border-0">
                <span className="font-medium">{AUDIT_LABEL[a.action] ?? a.action}</span>
                <span className="text-muted-foreground" dir="ltr">{fmtDate(a.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

const AUDIT_LABEL: Record<string, string> = {
  "meta.messenger_saved": "حفظ إعدادات Messenger",
  "meta.whatsapp_saved": "حفظ إعدادات واتساب",
  "meta.secret_deleted": "حذف سر محفوظ",
  "meta.whatsapp_webhook_tested": "اختبار استقبال Webhook واتساب",
  "meta.base_url_captured": "اعتماد رابط المنصة تلقائيًا",
};

const KEY_LABEL: Record<string, string> = { missing: "غير موجود", public: "مفتاح عام (ليس مفتاح الخدمة)", unknown: "غير معروف", service: "مفتاح الخدمة" };

/** Recent Facebook connection attempts with the exact failure reason, so problems are diagnosed from here. */
type AttemptDetails = { reason?: string; repeat?: boolean; host?: string; startedOn?: string; ageMinutes?: number; serverKey?: string; statePrefix?: string; error?: string };
function OAuthAttempts({ items }: { items: { id: string; action: string; details: Record<string, any>; created_at: string }[] }) {
  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <p className="font-semibold">آخر محاولات ربط صفحات Facebook</p>
      {items.length === 0 ? <p className="text-xs text-muted-foreground">لا توجد محاولات مسجلة بعد. ستظهر هنا كل محاولة ربط مع سبب الفشل إن وجد.</p> : (
        <ul className="space-y-2 text-xs">
          {items.map((a) => {
            const d = (a.details ?? {}) as AttemptDetails;
            const failed = a.action === "meta.oauth_failed";
            const title = a.action === "meta.oauth_started" ? "بدأ الربط" : failed ? (META_ERROR_LABEL[d.reason ?? ""] ?? d.reason) : d.repeat ? "رجع من Facebook (تكرار — تم التعامل معه)" : "رجع من Facebook بنجاح";
            return (
              <li key={a.id} className="space-y-1 rounded-lg bg-muted p-2">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className={failed ? "font-medium text-destructive" : "font-medium text-brand-deep"}>{title}</span>
                  <span className="text-muted-foreground" dir="ltr">{fmtDate(a.created_at)}</span>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                  {d.host && <span>الموقع: <span dir="ltr">{d.host}</span></span>}
                  {d.startedOn && <span>بدأ من: <span dir="ltr">{String(d.startedOn).replace(/\/api\/.*$/, "")}</span></span>}
                  {typeof d.ageMinutes === "number" && <span>بعد {d.ageMinutes} دقيقة من البدء</span>}
                  {d.serverKey && <span>مفتاح الخادم: {KEY_LABEL[d.serverKey] ?? d.serverKey}</span>}
                  {d.statePrefix && <span>رمز: <span dir="ltr">{d.statePrefix}…</span></span>}
                </div>
                {d.error && <p className="break-words text-destructive" dir="auto">{String(d.error)}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

const STATE_LABEL: Record<string, string> = { incomplete: "غير مكتمل", needs_external: "يحتاج إعدادًا خارجيًا", under_review: "قيد المراجعة", ready_to_test: "جاهز للاختبار", working: "يعمل" };

function WaStatus({ d }: { d: { waStatus: { state: string; reason: string } } }) {
  const st = d.waStatus;
  return (
    <div className="space-y-1 rounded border p-2 text-xs">
      <Badge variant={st.state === "working" ? "default" : st.state === "incomplete" || st.state === "needs_external" ? "destructive" : "secondary"}>{STATE_LABEL[st.state] ?? st.state}</Badge>
      <p className="text-muted-foreground">{st.reason}</p>
      <p className="text-muted-foreground">للتشغيل لكل العملاء يلزم في Meta: توثيق النشاط، Tech Provider، وموافقة App Review على whatsapp_business_management وwhatsapp_business_messaging. في Webhooks اشترك في: messages, smb_message_echoes, history, smb_app_state_sync, account_update.</p>
    </div>
  );
}

function WebhookTest({ d }: { d: { waWebhookTest: { at: string | null; ok: boolean | null; error: string | null } } }) {
  const t = useTestWhatsAppWebhook();
  const last = d.waWebhookTest;
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" disabled={t.isPending} onClick={() => t.mutate()}>{t.isPending ? "جارٍ الاختبار…" : "اختبار استقبال Webhook"}</Button>
      <TestResult r={t.data} />
      {!t.data && last.at && <p className={`text-xs ${last.ok ? "text-brand" : "text-destructive"}`}>آخر اختبار ({fmtDate(last.at)}): {last.ok ? "ناجح" : last.error}</p>}
    </div>
  );
}
