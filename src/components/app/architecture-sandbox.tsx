import { useState } from "react";
import { toast } from "sonner";
import { FlaskConical, Power, Rocket } from "lucide-react";
import { usePublishArchitecture, useSimulate, useStopArchitecture } from "@/lib/architecture";
import { LIVE_STATUS } from "@/core/runtime/guards";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { emptyOrder } from "@/core/runtime/order";

const STATUS_TONE: Record<string, string> = { ok: "bg-emerald-100 text-emerald-900", skipped: "bg-muted text-muted-foreground", warning: "bg-amber-100 text-amber-900", failed: "bg-red-100 text-red-900" };
const OUTCOME: Record<string, string> = { reply: "رد آلي", clarify: "سؤال توضيحي", human: "تحويل لموظف", fallback: "رد احتياطي آمن" };

export function PublishButton({ versionId, status }: { versionId: string; status: string }) {
  const pub = usePublishArchitecture();
  const stop = useStopArchitecture();
  if (status === LIVE_STATUS) return (
    <Button size="sm" variant="destructive" disabled={stop.isPending} onClick={() => {
      if (!window.confirm("إيقاف الرد الآلي على العملاء؟ ستبقى الرسائل تصل وتردّون عليها يدويًا.")) return;
      stop.mutate(versionId, { onSuccess: () => toast.success("تم إيقاف الرد الآلي"), onError: (e) => toast.error(e.message) });
    }}><Power className="size-4" />{stop.isPending ? "جارٍ الإيقاف…" : "إيقاف الرد الآلي"}</Button>
  );
  return (
    <Button size="sm" variant="outline" disabled={pub.isPending} onClick={() => {
      if (!window.confirm("تشغيل الرد الآلي؟ بعد الفحص ستبدأ هذه النسخة بالرد على رسائل العملاء الحقيقيين فورًا.")) return;
      pub.mutate(versionId, {
        onSuccess: (r) => r.ok ? toast.success("الرد الآلي يعمل الآن على رسائل العملاء") : toast.error(`لم تُعتمد: ${r.problems.slice(0, 3).join("، ")}`),
        onError: (e) => toast.error(e.message),
      });
    }}><Rocket className="size-4" />{pub.isPending ? "جارٍ الفحص…" : "تشغيل الرد الآلي"}</Button>
  );
}

export function SandboxPanel() {
  const [msg, setMsg] = useState("");
  const [history, setHistory] = useState<{ direction: "inbound" | "outbound"; body: string }[]>([]);
  const [orderState, setOrderState] = useState(emptyOrder);
  const sim = useSimulate();
  const r = sim.data;
  const run = () => {
    const message = msg.trim();
    if (!message) return;
    sim.mutate({ message, recentMessages: history, orderState }, {
      onSuccess: (result) => {
        if (result.orderState) setOrderState(result.orderState);
        setHistory((old) => {
          const next: { direction: "inbound" | "outbound"; body: string }[] = [...old, { direction: "inbound", body: message }, { direction: "outbound", body: result.reply }];
          return next.slice(-10);
        });
        setMsg("");
      },
      onError: (e) => toast.error(e.message),
    });
  };
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <div className="flex items-center gap-2"><FlaskConical className="size-4" /><h2 className="font-semibold">مختبر المحاكاة</h2>
        <span className="text-xs text-muted-foreground">نفس محرك التشغيل — لا يُرسل شيئًا للعملاء ولا يُنشئ طلبات</span></div>
      <p className="text-xs text-muted-foreground">يتذكر المختبر آخر 10 رسائل بينك وبين النظام، حتى تقدر تكمل نفس الحوار برد قصير مثل «جملة».</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Textarea value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="اكتب رسالة كأنك عميل…" aria-label="رسالة تجريبية" className="min-h-16" />
        <Button className="sm:self-end" disabled={!msg.trim() || sim.isPending} onClick={run}>
          {sim.isPending ? "جارٍ التشغيل…" : "تشغيل"}</Button>
      </div>
      {history.length > 0 && <Button size="sm" variant="ghost" disabled={sim.isPending} onClick={() => { setHistory([]); setOrderState(emptyOrder()); sim.reset(); }}>محادثة تجريبية جديدة</Button>}
      {r && (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Badge>{OUTCOME[r.outcome]}</Badge>
              {r.intentLabel && <Badge variant="secondary">{r.intentLabel} · {Math.round(r.confidence * 100)}%</Badge>}
              <Badge variant="outline">{r.totalMs} مللي ثانية</Badge>
              {r.versionStatus !== LIVE_STATUS && <Badge variant="outline">على المسودة</Badge>}
            </div>
            <div className="whitespace-pre-wrap rounded-lg bg-primary/10 p-3 text-sm" data-testid="sandbox-reply">{r.reply}</div>
            {r.issues.length > 0 && (
              <div className="rounded-lg border border-amber-300 p-2 text-xs">
                <div className="mb-1 font-medium">ادعاءات غير مُسندة تم تصحيحها:</div>
                {r.issues.map((i, k) => <div key={k}>• {i.value}</div>)}
              </div>
            )}
            {r.facts.length > 0 && (
              <div className="text-xs text-muted-foreground">الحقائق من الكتالوج: {r.facts.map((f) => `${f.name}${f.price != null ? ` (${f.price})` : ""}`).join("، ")}</div>
            )}
          </div>
          <ol className="space-y-1 text-sm">
            {r.trace.map((t, k) => (
              <li key={k} className="flex items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 font-mono text-xs ${STATUS_TONE[t.status]}`}>{t.code}</span>
                <span className="min-w-0 flex-1 truncate">{t.label}{t.detail ? ` — ${t.detail}` : ""}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{t.ms}ms</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
