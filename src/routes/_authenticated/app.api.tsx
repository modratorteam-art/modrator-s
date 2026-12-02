import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, Eye, EyeOff, RefreshCw, RotateCcw, Plug } from "lucide-react";
import { PageHeader, LoadingState, ErrorState, EmptyState } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useScope } from "@/lib/scope";
import { getApiPanel, saveApiAccess, rotateApiKey, rotateSigningSecret, revealSigningSecret, saveExternal, testExternal, retryOutbound } from "@/lib/api.functions";
import { API_EVENTS, API_PERMISSIONS, type ApiPermission, type Permissions } from "@/core/api";

export const Route = createFileRoute("/_authenticated/app/api")({
  head: () => ({
    meta: [
      { title: "الاتصال بالـ API — Modrator" },
      { name: "description", content: "صلاحيات ومفاتيح الربط مع الأنظمة الخارجية وأرشيف العمليات" },
      { property: "og:title", content: "الاتصال بالـ API — Modrator" },
      { property: "og:description", content: "صلاحيات ومفاتيح الربط مع الأنظمة الخارجية وأرشيف العمليات" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ApiPage,
});

const PERM_LABEL: Record<ApiPermission, string> = {
  orders_read: "قراءة الطلبات", orders_write: "تحديث حالة الطلبات", catalog_read: "قراءة المنتجات والأسعار", customers_read: "قراءة بيانات العملاء",
};
const EVENT_LABEL: Record<string, string> = { "order.created": "فور تأكيد طلب جديد في المحادثة", "order.status_changed": "عند تغيّر حالة طلب", test: "اختبار اتصال" };

type Panel = Awaited<ReturnType<typeof getApiPanel>>;
type Log = Panel["logs"][number];

function copy(text: string) { void navigator.clipboard.writeText(text).then(() => toast.success("تم النسخ")); }

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border bg-card p-5 shadow-xs space-y-4">
      <div><h2 className="font-display text-lg font-bold">{title}</h2>{hint && <p className="text-sm text-muted-foreground">{hint}</p>}</div>
      {children}
    </section>
  );
}

function ApiPage() {
  const scope = useScope();
  const qc = useQueryClient();
  const get = useServerFn(getApiPanel);
  const key = ["api-panel", scope.workspaceId];
  const q = useQuery({ queryKey: key, queryFn: () => get({ data: { workspaceId: scope.workspaceId } }) });
  const refresh = () => qc.invalidateQueries({ queryKey: key });
  const canEdit = scope.role === "owner" || scope.role === "admin";
  if (q.isPending) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const p = q.data;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <PageHeader title="الاتصال بالـ API" />
      {!canEdit && <p className="rounded-md bg-muted p-3 text-sm">يمكنك الاطلاع فقط؛ التعديل لمالك المتجر أو المدير.</p>}
      <AccessSection p={p} canEdit={canEdit} onDone={refresh} />
      <KeysSection p={p} canEdit={canEdit} onDone={refresh} />
      <LogTable title="أرشيف عمليات الـ API الواردة" logs={p.logs.filter((l: Log) => l.direction === "inbound")} canRetry={false} onDone={refresh} />
      <ExternalSection p={p} canEdit={canEdit} onDone={refresh} />
      <LogTable title="أرشيف عمليات النظام الخارجي" logs={p.logs.filter((l: Log) => l.direction === "outbound")} canRetry={canEdit} onDone={refresh} />
    </div>
  );
}

function AccessSection({ p, canEdit, onDone }: { p: Panel; canEdit: boolean; onDone: () => void }) {
  const scope = useScope();
  const save = useServerFn(saveApiAccess);
  const m = useMutation({
    mutationFn: (v: { enabled: boolean; permissions: Permissions }) => save({ data: { workspaceId: scope.workspaceId, ...v } }),
    onSuccess: () => { toast.success("تم الحفظ"); onDone(); }, onError: (e) => toast.error(e.message),
  });
  const set = (patch: Partial<{ enabled: boolean; permissions: Permissions }>) => m.mutate({ enabled: p.enabled, permissions: p.permissions, ...patch });
  return (
    <Section title="الصلاحيات" hint="أي طلب لصلاحية مغلقة يُرفض تلقائيًا ويُسجَّل في الأرشيف.">
      <Row label="تشغيل الربط"><Switch checked={p.enabled} disabled={!canEdit || m.isPending} onCheckedChange={(v) => set({ enabled: v })} aria-label="تشغيل الربط" /></Row>
      <div className="divide-y rounded-lg border">
        {API_PERMISSIONS.map((perm) => (
          <Row key={perm} label={PERM_LABEL[perm]} className="px-4 py-3">
            <Switch checked={p.permissions[perm]} disabled={!canEdit || m.isPending} aria-label={PERM_LABEL[perm]}
              onCheckedChange={(v) => set({ permissions: { ...p.permissions, [perm]: v } })} />
          </Row>
        ))}
      </div>
    </Section>
  );
}

function Row({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return <div className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 ${className}`}><span className="min-w-0 text-sm font-medium">{label}</span><div className="shrink-0">{children}</div></div>;
}

function SecretField({ label, value, shown, onToggle, actions }: { label: string; value: string; shown: boolean; onToggle?: () => void; actions?: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex flex-wrap items-center gap-2">
        <code dir="ltr" className="min-w-0 flex-1 truncate rounded-md border bg-muted px-3 py-2 text-sm">{shown ? value : "••••••••••••••••"}</code>
        {onToggle && <Button size="icon" variant="outline" onClick={onToggle} aria-label={shown ? "إخفاء" : "إظهار"}>{shown ? <EyeOff /> : <Eye />}</Button>}
        {shown && value && <Button size="icon" variant="outline" onClick={() => copy(value)} aria-label="نسخ"><Copy /></Button>}
        {actions}
      </div>
    </div>
  );
}

function KeysSection({ p, canEdit, onDone }: { p: Panel; canEdit: boolean; onDone: () => void }) {
  const scope = useScope();
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  const base = `${origin}/api/public/v1/${scope.workspaceId}`;
  const [newKey, setNewKey] = useState<string | null>(null);
  const [signing, setSigning] = useState<string | null>(null);
  const rot = useServerFn(rotateApiKey), rotS = useServerFn(rotateSigningSecret), rev = useServerFn(revealSigningSecret);
  const wid = { data: { workspaceId: scope.workspaceId } };
  const mKey = useMutation({ mutationFn: () => rot(wid), onSuccess: (r) => { setNewKey(r.key); onDone(); }, onError: (e) => toast.error(e.message) });
  const mSig = useMutation({ mutationFn: () => rotS(wid), onSuccess: (r) => { setSigning(r.secret); onDone(); }, onError: (e) => toast.error(e.message) });
  const mRev = useMutation({ mutationFn: () => rev(wid), onSuccess: (r) => setSigning(r.secret ?? ""), onError: (e) => toast.error(e.message) });
  const shownKey = newKey ?? (p.keyLast4 ? `mk_…${p.keyLast4}` : "");
  const curl = `curl ${base}/orders \\\n  -H "Authorization: Bearer ${newKey ?? "YOUR_API_KEY"}"`;
  return (
    <Section title="بيانات الـ API وعوامل الأمان">
      <div className="space-y-1.5">
        <Label>الرابط الأساسي</Label>
        <div className="flex items-center gap-2">
          <code dir="ltr" className="min-w-0 flex-1 truncate rounded-md border bg-muted px-3 py-2 text-sm">{base}</code>
          <Button size="icon" variant="outline" onClick={() => copy(base)} aria-label="نسخ الرابط"><Copy /></Button>
        </div>
        <p className="text-xs text-muted-foreground" dir="ltr">GET /orders · GET /orders/:id · POST /orders/:id/status · GET /catalog · GET /customers</p>
      </div>
      <p className="text-sm">المصادقة: مفتاح API القديم عبر <code dir="ltr">Authorization: Bearer &lt;API_KEY&gt;</code> أو <code dir="ltr">x-api-key</code>، أو Access Token من OAuth عبر <code dir="ltr">Authorization: Bearer &lt;ACCESS_TOKEN&gt;</code>. يتطلب OAuth نطاقًا مطابقًا للطلب، كما تبقى صلاحية المساحة مفعلة من هذه الصفحة.</p>
      <SecretField label="مفتاح الـ API السري" value={shownKey} shown={!!newKey || !!p.keyLast4}
        actions={canEdit && <Button variant="outline" disabled={mKey.isPending} onClick={() => { if (!p.keyLast4 || confirm("سيتوقف المفتاح الحالي فورًا. متابعة؟")) mKey.mutate(); }}><RefreshCw />{p.keyLast4 ? "إعادة توليد" : "توليد مفتاح"}</Button>} />
      {newKey ? <p className="text-sm rounded-md bg-muted p-2">انسخ المفتاح الآن؛ لن يظهر كاملًا مرة أخرى.</p>
        : p.keyLast4 ? <p className="text-xs text-muted-foreground">يُحفظ المفتاح مشفّرًا بلا رجعة، ويظهر كاملًا مرة واحدة فقط عند توليده.</p> : null}
      <SecretField label="مفتاح التوقيع (HMAC)" value={signing ?? ""} shown={signing !== null}
        {...(p.hasSigning && canEdit ? { onToggle: () => (signing !== null ? setSigning(null) : mRev.mutate()) } : {})}
        actions={canEdit && <Button variant="outline" disabled={mSig.isPending} onClick={() => { if (!p.hasSigning || confirm("سيتغير مفتاح التوقيع لدى النظام الخارجي. متابعة؟")) mSig.mutate(); }}><RefreshCw />{p.hasSigning ? "إعادة توليد" : "توليد"}</Button>} />
      <p className="text-xs text-muted-foreground">كل إشعار نرسله يحمل <code dir="ltr">x-signature = HMAC-SHA256(secret, timestamp + "." + body)</code> و<code dir="ltr">x-timestamp</code> ليتحقق الطرف الآخر من أنه منّا.</p>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between"><Label>مثال سريع</Label><Button size="sm" variant="ghost" onClick={() => copy(curl)}><Copy />نسخ</Button></div>
        <pre dir="ltr" className="overflow-x-auto rounded-md bg-muted p-3 text-xs">{curl}</pre>
      </div>
    </Section>
  );
}

function ExternalSection({ p, canEdit, onDone }: { p: Panel; canEdit: boolean; onDone: () => void }) {
  const scope = useScope();
  const [name, setName] = useState(p.externalName), [url, setUrl] = useState(p.externalUrl), [token, setToken] = useState("");
  const [events, setEvents] = useState<string[]>(p.externalEvents), [enabled, setEnabled] = useState(p.externalEnabled);
  const save = useServerFn(saveExternal), test = useServerFn(testExternal);
  const mSave = useMutation({
    mutationFn: () => save({ data: { workspaceId: scope.workspaceId, name, url, enabled, events: events as (typeof API_EVENTS)[number][], ...(token ? { token } : {}) } }),
    onSuccess: () => { toast.success("تم حفظ الربط"); setToken(""); onDone(); }, onError: (e) => toast.error(e.message),
  });
  const mTest = useMutation({
    mutationFn: () => test({ data: { workspaceId: scope.workspaceId } }),
    onSuccess: (r) => { r.ok ? toast.success(`الاتصال ناجح (${r.status})`) : toast.error(`فشل الاتصال: ${r.error}`); onDone(); }, onError: (e) => toast.error(e.message),
  });
  return (
    <Section title="ربط نظام خارجي" hint="شركة شحن، نظام محاسبي أو ERP — نرسل له الأحداث المختارة تلقائيًا.">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="ext-name">اسم النظام</Label><Input id="ext-name" value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)} placeholder="مثال: شركة الشحن" /></div>
        <div className="space-y-1.5"><Label htmlFor="ext-url">رابط الـ Webhook</Label><Input id="ext-url" dir="ltr" value={url} disabled={!canEdit} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" /></div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="ext-token">التوكن أو المفتاح السري الخاص به</Label>
        <Input id="ext-token" dir="ltr" type="password" value={token} disabled={!canEdit} onChange={(e) => setToken(e.target.value)} placeholder={p.externalTokenLast4 ? `محفوظ ••••${p.externalTokenLast4} — اكتب جديدًا للاستبدال` : "اختياري"} />
      </div>
      <div className="space-y-2">
        <Label>الأحداث المرسلة</Label>
        {API_EVENTS.map((ev) => (
          <label key={ev} className="flex items-center gap-2 text-sm">
            <Checkbox checked={events.includes(ev)} disabled={!canEdit} onCheckedChange={(v) => setEvents((x) => (v ? [...x, ev] : x.filter((e) => e !== ev)))} />
            {EVENT_LABEL[ev]}
          </label>
        ))}
      </div>
      <Row label="تفعيل الإرسال"><Switch checked={enabled} disabled={!canEdit} onCheckedChange={setEnabled} aria-label="تفعيل الإرسال" /></Row>
      {canEdit && (
        <div className="flex flex-wrap gap-2 border-t pt-4">
          <Button onClick={() => mSave.mutate()} disabled={mSave.isPending}>حفظ</Button>
          <Button variant="outline" onClick={() => mTest.mutate()} disabled={mTest.isPending || !p.externalUrl}><Plug />اختبار الاتصال</Button>
        </div>
      )}
    </Section>
  );
}

function LogTable({ title, logs, canRetry, onDone }: { title: string; logs: Log[]; canRetry: boolean; onDone: () => void }) {
  const scope = useScope();
  const [open, setOpen] = useState<Log | null>(null);
  const retry = useServerFn(retryOutbound);
  const m = useMutation({
    mutationFn: (id: string) => retry({ data: { workspaceId: scope.workspaceId, logId: id } }),
    onSuccess: (r) => { r.ok ? toast.success("أُعيد الإرسال بنجاح") : toast.error(`فشلت إعادة المحاولة: ${r.error}`); onDone(); }, onError: (e) => toast.error(e.message),
  });
  return (
    <Section title={title}>
      {logs.length === 0 ? <EmptyState title="لا توجد عمليات بعد" /> : (
        <div className="divide-y rounded-lg border">
          {logs.map((l) => (
            <div key={l.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 sm:flex">
              <div className="min-w-0 flex-1">
                <p dir="ltr" className="truncate text-end font-mono text-sm">{l.method} {l.target}</p>
                <p className="text-xs text-muted-foreground">{new Date(l.createdAt).toLocaleString("ar-EG")}{l.error ? ` — ${l.error}` : ""}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Badge variant={l.ok ? "secondary" : "destructive"}>{l.statusCode ?? "—"}</Badge>
                <Button size="sm" variant="ghost" onClick={() => setOpen(l)}>التفاصيل</Button>
                {canRetry && !l.ok && <Button size="sm" variant="outline" disabled={m.isPending} onClick={() => m.mutate(l.id)}><RotateCcw />إعادة المحاولة</Button>}
              </div>
            </div>
          ))}
        </div>
      )}
      <Sheet open={!!open} onOpenChange={(v) => !v && setOpen(null)}>
        <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-lg">
          <SheetHeader><SheetTitle>تفاصيل العملية</SheetTitle></SheetHeader>
          {open && (
            <div className="space-y-4 p-4">
              <p dir="ltr" className="font-mono text-sm">{open.method} {open.target} → {open.statusCode ?? "—"}</p>
              <div><Label>المحتوى المرسل</Label><pre dir="ltr" className="mt-1 overflow-x-auto rounded-md bg-muted p-3 text-xs">{open.request}</pre></div>
              <div><Label>الرد</Label><pre dir="ltr" className="mt-1 overflow-x-auto rounded-md bg-muted p-3 text-xs">{open.response}</pre></div>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </Section>
  );
}
