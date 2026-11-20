// Settings sections: real channel/AI/payment status, delivery review, wallet, usage.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { useCompleteWhatsAppSignup, useConnectWhatsAppManual, useDisconnectWhatsApp, useWhatsAppSignupConfig, useConnectMessengerPage, useDisconnectMessenger, useMessengerPages, useStartMessengerConnect } from "@/lib/meta";
import { META_ERROR_LABEL } from "@/core/channels/meta";
import { signupOutcome, type SignupSession } from "@/core/channels/whatsapp";
import { reviewDeliveriesQuery, usageQuery, useCheckChannel, useIntegrationStatus, useResolveDelivery, useRunRecovery, useSaveChannel, walletQuery } from "@/lib/integrations";
import { CONNECTION_LABEL, type ConnectionStatus } from "@/core/channels";
import { fmtDate } from "@/lib/format";
import { accountQuery } from "@/lib/account";
import { AccordionBox } from "@/components/app/accordion-box";
import { HandoverTroubleshootCard } from "@/components/app/handover-troubleshoot";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Confirm, ErrorState, LoadingState, NotActiveNote } from "./states";

const NAME = { messenger: "Messenger", whatsapp: "WhatsApp" } as const;
const ID_LABEL = { messenger: "معرّف صفحة Facebook", whatsapp: "معرّف رقم الهاتف (phone_number_id)" } as const;
const MISSING = {
  messenger: "إعدادات تطبيق Meta على المنصة غير مكتملة بعد — تواصل مع مدير المنصة.",
  whatsapp: "ربط واتساب غير متاح بعد — إعدادات المنصة غير مكتملة. تواصل مع مدير المنصة.",
} as const;
const DEL: Record<string, string> = { unknown: "نتيجة غير معروفة", exhausted: "استنفدت المحاولات", failed: "فشل" };
const variant = (st: ConnectionStatus) => (st === "connected_tested" ? "default" : st === "error" || st === "disconnected" ? "destructive" : "secondary");

/** Health page: connections, handover troubleshooting, delivery review. */
export function ConnectionHealthSections() {
  const s = useScope();
  const canEdit = s.role === "owner" || s.role === "admin";
  const status = useQuery(useIntegrationStatus()(s));
  return (
    <>
      <AccordionBox title="القنوات وحالة الاتصال">
        {canEdit && <MessengerPagePicker />}
        {status.isLoading ? <LoadingState rows={2} /> : status.error ? <ErrorState error={status.error} /> : status.data?.channels.map((c) => (
          <ChannelRow key={c.channel} c={c} canEdit={canEdit} />
        ))}
      </AccordionBox>
      <HandoverTroubleshootCard canEdit={canEdit} />
      {canEdit && <DeliveryReview />}
    </>
  );
}

export function IntegrationSections() {
  const s = useScope();
  const status = useQuery(useIntegrationStatus()(s));
  return (
    <>
      <AccordionBox title="مزود الذكاء الاصطناعي وبوابة الدفع">
        {status.data && (
          <>
            <div className="flex items-center justify-between text-sm">
              <span>الذكاء الاصطناعي</span>
              <Badge variant={status.data.ai.configured && status.data.ai.lastSuccessAt ? "default" : "secondary"}>
                {!status.data.ai.configured ? "غير مُعدّ" : status.data.ai.lastSuccessAt ? "متصل وتم اختباره" : "مُعدّ — لم يُختبر بعد"}
              </Badge>
            </div>
            {status.data.ai.lastSuccessAt && <p className="text-xs text-muted-foreground">آخر تحليل ناجح: {fmtDate(status.data.ai.lastSuccessAt)}</p>}
            <div className="flex items-center justify-between text-sm"><span>بوابة الدفع</span><Badge variant="secondary">غير مُعدّة</Badge></div>
            <NotActiveNote>شحن الرصيد مؤجل حتى اختيار مزود الدفع وتوفير بيانات الربط. لا يتم أي شحن مالي حاليًا.</NotActiveNote>
          </>
        )}
      </AccordionBox>
      <Wallet />
      <Usage />
    </>
  );
}

type Ch = { channel: "messenger" | "whatsapp"; configured: boolean; externalId: string | null; displayName: string | null; lastError: string | null; lastInboundAt: string | null; lastOutboundAt: string | null; lastCheckedAt: string | null; status: ConnectionStatus };

function ChannelRow({ c, canEdit }: { c: Ch; canEdit: boolean }) {
  const s = useScope();
  const save = useSaveChannel(s);
  const check = useCheckChannel(s);
  const [id, setId] = useState(c.externalId ?? "");
  const err = (e: Error) => toast.error(e.message);
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="flex items-center justify-between"><span className="font-medium">{NAME[c.channel]}{c.displayName ? ` · ${c.displayName}` : ""}</span><Badge variant={variant(c.status)}>{CONNECTION_LABEL[c.status]}</Badge></div>
      {!c.configured && <p className="text-xs text-muted-foreground">{MISSING[c.channel]}</p>}
      {c.lastError && <p className="text-xs text-destructive">الخطأ: {c.lastError}</p>}
      <p className="text-xs text-muted-foreground">
        آخر رسالة واردة: {c.lastInboundAt ? fmtDate(c.lastInboundAt) : "—"} · آخر إرسال ناجح: {c.lastOutboundAt ? fmtDate(c.lastOutboundAt) : "—"} · آخر فحص: {c.lastCheckedAt ? fmtDate(c.lastCheckedAt) : "—"}
      </p>
      {canEdit && c.configured && c.channel === "messenger" && <MessengerControls c={c} />}
      {canEdit && c.configured && c.channel === "whatsapp" && <WhatsAppControls c={c} />}
    </div>
  );
}

function DeliveryReview() {
  const s = useScope();
  const q = useQuery(reviewDeliveriesQuery(s));
  const resolve = useResolveDelivery(s);
  const recover = useRunRecovery(s);
  const err = (e: Error) => toast.error(e.message);
  return (
    <AccordionBox title="عمليات إرسال تحتاج مراجعة">
      <Button size="sm" variant="outline" disabled={recover.isPending} onClick={() => recover.mutate(undefined, { onSuccess: (r) => toast.success(`تمت المعالجة: ${r.events} حدث، ${r.sends} إرسال`), onError: err })}>تشغيل المعالجة المعلّقة الآن</Button>
      {q.isLoading ? <LoadingState rows={1} /> : q.error ? <ErrorState error={q.error} /> : !q.data?.length ? <p className="text-sm text-muted-foreground">لا توجد عمليات تحتاج مراجعة.</p> : q.data.map((d) => (
        <div key={d.id} className="space-y-1 rounded-lg border p-3 text-sm">
          <div className="flex flex-wrap gap-1"><Badge variant="destructive">{DEL[d.status] ?? d.status}</Badge><Badge variant="outline">{NAME[d.channel as "messenger"] ?? d.channel}</Badge><Badge variant="outline">{d.attempts} محاولات</Badge></div>
          {d.last_error && <p className="text-xs text-muted-foreground">{d.last_error}</p>}
          <p className="text-xs text-muted-foreground">{fmtDate(d.updated_at)}</p>
          <div className="flex gap-2">
            <Confirm trigger={<Button size="sm" variant="outline">إعادة الإرسال</Button>} title="إعادة الإرسال؟" description={d.status === "unknown" ? "قد تكون الرسالة وصلت بالفعل؛ إعادة الإرسال قد تُكررها لدى العميل." : "سيتم إرسال الرد مرة أخرى عبر القناة."} onConfirm={() => resolve.mutate({ deliveryId: d.id, action: "resend" }, { onSuccess: () => toast.success("تمت المحاولة"), onError: err })} />
            {d.status !== "failed" && <Button size="sm" variant="ghost" onClick={() => resolve.mutate({ deliveryId: d.id, action: "mark_failed" }, { onSuccess: () => toast.success("تم التعليم كفاشلة"), onError: err })}>تعليم كفاشلة</Button>}
          </div>
        </div>
      ))}
    </AccordionBox>
  );
}

function Wallet() {
  const s = useScope();
  const q = useQuery(walletQuery(s));
  return (
    <AccordionBox title="الرصيد والمعاملات">
      {q.isLoading ? <LoadingState rows={1} /> : q.error ? <ErrorState error={q.error} /> : (
        <>
          <p className="text-sm">الرصيد الحالي: <strong dir="ltr">{Number(q.data?.wallet?.balance ?? 0).toFixed(2)} {q.data?.wallet?.currency ?? "USD"}</strong></p>
          {!q.data?.transactions?.length ? <p className="text-sm text-muted-foreground">لا توجد معاملات بعد.</p> : q.data.transactions.map((t) => (
            <div key={t.id} className="flex justify-between text-sm">
              <span>{t.kind === "credit" ? "إضافة" : "خصم"} · {t.source}</span>
              <span className="text-muted-foreground" dir="ltr">{t.kind === "credit" ? "+" : "-"}{Number(t.amount).toFixed(2)} → {Number(t.balance_after).toFixed(2)} · {fmtDate(t.created_at)}</span>
            </div>
          ))}
        </>
      )}
    </AccordionBox>
  );
}

const METRIC: Record<string, string> = { ai_intent_call: "تحليل نية (ذكاء اصطناعي)", ai_reply_call: "توليد رد (ذكاء اصطناعي)", messenger_message_sent: "رسالة Messenger مُرسلة", whatsapp_message_sent: "رسالة WhatsApp مُرسلة" };

function Usage() {
  const s = useScope();
  const q = useQuery(usageQuery(s));
  return (
    <AccordionBox title="سجل استهلاك الخدمة">
      {q.isLoading ? <LoadingState rows={1} /> : q.error ? <ErrorState error={q.error} /> : !q.data?.length ? <p className="text-sm text-muted-foreground">لا يوجد استهلاك مسجل بعد.</p> : (
        <>
          <div className="max-h-64 space-y-1 overflow-y-auto" dir="rtl">
            {q.data.map((u) => (
              <div key={u.id} className="flex justify-between gap-2 text-sm">
                <span className="shrink-0">{METRIC[u.metric] ?? u.metric} × {Number(u.quantity)}</span>
                <span className="text-left text-muted-foreground">{u.cost != null ? `${u.cost} (${u.cost_source})` : "التكلفة غير متاحة"} · {fmtDate(u.created_at)}</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">لا تُعرض تكلفة إلا عند توفر مصدر موثوق لها.</p>
        </>
      )}
    </AccordionBox>
  );
}

function MessengerControls({ c }: { c: Ch }) {
  const s = useScope();
  const start = useStartMessengerConnect(s);
  const disc = useDisconnectMessenger(s);
  const check = useCheckChannel(s);
  const err = (e: Error) => toast.error(e.message);
  const go = () => start.mutate(undefined, { onSuccess: (r) => { window.location.href = r.url; }, onError: err });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {!c.externalId ? (
        <Button size="sm" disabled={start.isPending} onClick={go}>ربط صفحة Facebook</Button>
      ) : (
        <>
          <Button size="sm" variant="outline" disabled={check.isPending} onClick={() => check.mutate("messenger", { onSuccess: (r) => (r.ok ? toast.success("تفويض الصفحة صالح") : toast.error(r.error ?? "فشل الفحص")), onError: err })}>فحص الاتصال</Button>
          <Button size="sm" variant="outline" disabled={start.isPending} onClick={go}>إعادة الربط / تحديث التفويض</Button>
          <Confirm trigger={<Button size="sm" variant="ghost">فصل الصفحة</Button>} title="فصل صفحة Facebook؟" description="ستتوقف الرسائل الواردة والردود على هذه الصفحة حتى تعيد ربطها." onConfirm={() => disc.mutate(undefined, { onSuccess: () => toast.success("تم فصل الصفحة"), onError: err })} />
        </>
      )}
    </div>
  );
}

/** Shown after returning from Facebook: choose which page to connect to this account. */
function MessengerPagePicker() {
  const s = useScope();
  const [state, setState] = useState<string | null>(null);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const e = q.get("meta_error");
    if (e) toast.error(META_ERROR_LABEL[e] ?? "تعذر إكمال الربط");
    const st = q.get("meta_state");
    if (st && /^[a-f0-9]{48}$/.test(st)) setState(st);
    if (e || st) { q.delete("meta_error"); q.delete("meta_state"); window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`); }
  }, []);
  const pages = useQuery({ ...useMessengerPages()(state ?? ""), enabled: !!state });
  const connect = useConnectMessengerPage(s);
  if (!state) return null;
  return (
    <div className="space-y-2 rounded-lg border border-brand/40 bg-brand/5 p-3 text-sm">
      <div className="flex items-center justify-between"><span className="font-medium">اختر صفحة Facebook لربطها</span><Button size="sm" variant="ghost" onClick={() => setState(null)}>إلغاء</Button></div>
      {pages.isLoading ? <LoadingState rows={1} /> : pages.error ? <ErrorState error={pages.error} /> : (
        <>
          {pages.data?.missingScopes.length ? <p className="text-xs text-destructive">صلاحيات لم تتم الموافقة عليها: {pages.data.missingScopes.join("، ")} — أعد الربط ووافق على كل الصلاحيات.</p> : null}
          {!pages.data?.pages.length ? <p className="text-xs text-muted-foreground">لا توجد صفحات يديرها حسابك أو لم تُمنح الصفحة أثناء الموافقة.</p> : (
            <div className="max-h-72 space-y-2 overflow-y-auto pe-1" dir="rtl">
              {pages.data.pages.map((p: { id: string; name: string; missingTasks: string[]; takenElsewhere: boolean }) => {
                const blocked = p.takenElsewhere || p.missingTasks.length > 0 || !!pages.data?.missingScopes.length;
                return (
                  <div key={p.id} className="flex items-center justify-between gap-2 rounded-md border bg-card p-2">
                    <div className="min-w-0"><p className="truncate font-medium">{p.name}</p>
                      <p className="text-xs text-muted-foreground" dir="ltr">{p.id}</p>
                      {p.takenElsewhere && <p className="text-xs text-destructive">مربوطة بحساب آخر على المنصة</p>}
                      {p.missingTasks.length > 0 && <p className="text-xs text-destructive">لا تملك صلاحية المراسلة على هذه الصفحة</p>}
                    </div>
                    <Button size="sm" disabled={blocked || connect.isPending} onClick={() => connect.mutate({ state, pageId: p.id }, { onSuccess: (r) => { toast.success(`تم ربط ${r.name}`); setState(null); }, onError: (e: Error) => toast.error(e.message) })}>ربط</Button>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* Loads Meta's official JS SDK once (needed for the WhatsApp Embedded Signup popup). */
function loadFbSdk(appId: string, version: string): Promise<any> {
  const w = window as any;
  if (w.FB) return Promise.resolve(w.FB);
  return new Promise((resolve, reject) => {
    w.fbAsyncInit = () => { w.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version }); resolve(w.FB); };
    const el = document.createElement("script");
    el.src = "https://connect.facebook.net/en_US/sdk.js"; el.async = true; el.defer = true; el.crossOrigin = "anonymous";
    el.onerror = () => reject(new Error("تعذر تحميل نافذة Meta — تحقق من الاتصال أو مانع الإعلانات"));
    document.body.appendChild(el);
  });
}

function WhatsAppControls({ c }: { c: Ch }) {
  const s = useScope();
  const cfg = useWhatsAppSignupConfig();
  const done = useCompleteWhatsAppSignup(s);
  const disc = useDisconnectWhatsApp(s);
  const check = useCheckChannel(s);
  const [busy, setBusy] = useState(false);
  const err = (e: Error) => toast.error(e.message);

  const connect = async () => {
    const k = cfg.data;
    if (!k?.ready || !k.appId || !k.configId) { toast.error("إعدادات واتساب على المنصة غير مكتملة"); return; }
    setBusy(true);
    let session: SignupSession = {};
    const onMsg = (ev: MessageEvent) => {
      if (!/facebook\.com$/.test(new URL(ev.origin).hostname)) return;
      try {
        const m = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
        if (m?.type === "WA_EMBEDDED_SIGNUP") session = { ...m.data, event: m.event };
      } catch { /* not ours */ }
    };
    window.addEventListener("message", onMsg);
    try {
      const FB = await loadFbSdk(k.appId, k.version);
      FB.login((resp: any) => {
        const code = resp?.authResponse?.code;
        // Give the session-info message a moment to arrive after the popup closes.
        setTimeout(() => {
          window.removeEventListener("message", onMsg);
          const o = signupOutcome(code, session);
          if (!o.ok) { setBusy(false); toast.error(o.message); return; }
          done.mutate({ code, phoneNumberId: session.phone_number_id!, wabaId: session.waba_id!, coexistence: o.coexistence }, {
            onSuccess: (r) => toast.success(r.coexistence ? `تم ربط ${r.name} — سيبقى رقمك يعمل على تطبيق واتساب بزنس. ${r.historyRequested ? "طلبنا من Meta مزامنة جهات الاتصال وسجل آخر 6 أشهر (متاح فقط خلال 24 ساعة من الربط)." : ""}` : `تم ربط ${r.name}`),
            onError: err, onSettled: () => setBusy(false),
          });
        }, 600);
      }, { config_id: k.configId, response_type: "code", override_default_response_type: true, extras: { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" } });
    } catch (e) { window.removeEventListener("message", onMsg); setBusy(false); err(e as Error); }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {!c.externalId ? (
          <Button size="sm" disabled={busy || cfg.isLoading} onClick={connect}>{busy ? "جارٍ الربط…" : "ربط واتساب"}</Button>
        ) : (
          <>
            <Button size="sm" variant="outline" disabled={check.isPending} onClick={() => check.mutate("whatsapp", { onSuccess: (r) => (r.ok ? toast.success("الاتصال سليم") : toast.error(r.error ?? "فشل الفحص")), onError: err })}>فحص الاتصال</Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={connect}>إعادة الربط</Button>
            <Confirm trigger={<Button size="sm" variant="ghost">فصل الرقم</Button>} title="فصل رقم واتساب؟" description="ستتوقف الردود الآلية على هذا الرقم. رقمك يظل يعمل عادي على تطبيق واتساب بزنس." onConfirm={() => disc.mutate(undefined, { onSuccess: () => toast.success("تم فصل الرقم"), onError: err })} />
          </>
        )}
      </div>
      {!c.externalId && <p className="text-xs text-muted-foreground">ستفتح نافذة Meta الرسمية: سجّل دخولك واختر رقمك. لو رقمك على تطبيق واتساب بزنس اختر «ربط تطبيق واتساب بزنس» ليستمر رقمك على هاتفك.</p>}
      {!c.externalId && <ManualWhatsApp />}
    </div>
  );
}

/** TEMPORARY: link a number without OAuth (remove once the Meta app is Live). Visible only to the platform owner's account. */
const MANUAL_CONNECT_EMAIL = "radyradwanads@gmail.com";
function ManualWhatsApp() {
  const s = useScope();
  const m = useConnectWhatsAppManual(s);
  const account = useQuery(accountQuery);
  const [open, setOpen] = useState(false);
  const [pid, setPid] = useState(""); const [waba, setWaba] = useState(""); const [token, setToken] = useState("");
  const run = () => m.mutate({ phoneNumberId: pid.trim(), wabaId: waba.trim(), token: token.trim() }, {
    onSuccess: (r) => { toast.success(`تم ربط ${r.name}`); setOpen(false); }, onError: (e: Error) => toast.error(e.message),
  });
  if (account.data?.email?.toLowerCase() !== MANUAL_CONNECT_EMAIL) return null;
  if (!open) return <Button size="sm" variant="link" className="h-auto p-0" onClick={() => setOpen(true)}>ربط يدوي بدون Meta (مؤقت)</Button>;
  return (
    <div className="space-y-2 rounded-md border border-dashed p-3">
      <p className="text-xs text-muted-foreground">ربط مؤقت أثناء التطوير: أدخل بيانات رقمك من Meta.</p>
      <Input dir="ltr" placeholder="Phone Number ID" value={pid} onChange={(e) => setPid(e.target.value)} />
      <Input dir="ltr" placeholder="WABA ID" value={waba} onChange={(e) => setWaba(e.target.value)} />
      <Input dir="ltr" type="password" placeholder="Permanent Access Token" value={token} onChange={(e) => setToken(e.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={m.isPending || !pid || !waba || !token} onClick={run}>{m.isPending ? "جارٍ الربط…" : "ربط الرقم"}</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>إلغاء</Button>
      </div>
    </div>
  );
}
