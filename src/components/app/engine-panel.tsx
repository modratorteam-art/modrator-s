// Conversation engine panel: item link, processing, intent history, workflow runs, reply drafts, manual intervention.
import { useState } from "react";
import { originalHoldReason } from "@/core/learning/claim";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { catalogListQuery } from "@/lib/catalog";
import { engineQuery, useManualReply, useProcessEvent, useResumeAutomation, useReviewDraft, useReviewIntent, useSetConversationItem, type ReplyDraft, type IntentEval } from "@/lib/engine";
import { SYSTEMS } from "@/lib/systems";
import { INTENT_VOCAB } from "@/core/intent";
import { fmtDate } from "@/lib/format";
import { useSendDraft } from "@/lib/integrations";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Confirm, Field, LoadingState, ErrorState } from "./states";

const STATE: Record<string, string> = { undetermined: "غير محددة", possible: "محتملة", likely: "مرجحة", confirmed: "مؤكدة" };
const DRAFT: Record<string, string> = { draft: "مسودة", needs_review: "يحتاج مراجعة", approved: "معتمد (لم يُرسل)", sent: "أُرسل", send_failed: "فشل الإرسال", cancelled: "أُلغي", simulated_sent: "تمت محاكاة الإرسال (لم يُرسل فعليًا)" };
const MODE: Record<string, string> = { auto: "رد آلي", review: "مراجعة بشرية", human: "تدخل بشري", held: "معلّق" };
const EXEC: Record<string, string> = { running: "قيد التنفيذ", waiting: "بانتظار حدث", paused: "موقوف مؤقتًا", completed: "مكتمل", failed: "فشل", stopped: "متوقف" };
const OUTCOME: Record<string, string> = { flow_selected: "اختيار المسار", flow_handoff: "انتقال من مسار آخر", flow_left: "ترك المسار", handoff_rejected: "رفض الانتقال", transition: "انتقال", waiting: "انتظار", timeout: "انتهاء المهلة", completed: "اكتمال", no_transition: "لا انتقال", loop_exhausted: "انتهاء الحلقة", action_failed: "فشل إجراء", handoff: "تحويل لمسار" };

export function EnginePanel({ conversationId, itemId, paused, lastInbound, isTest = false }: { conversationId: string; itemId: string | null; paused: boolean; lastInbound: { id: string } | null; isTest?: boolean }) {
  const s = useScope();
  const t = SYSTEMS[s.system].terms;
  const q = useQuery(engineQuery(s, conversationId));
  const items = useQuery(catalogListQuery(s));
  const proc = useProcessEvent(s, conversationId);
  const manual = useManualReply(s, conversationId);
  const resume = useResumeAutomation(s, conversationId);
  const setItem = useSetConversationItem(s, conversationId);
  const [test, setTest] = useState("");
  const [reply, setReply] = useState({ body: "", reason: "" });
  const err = (e: Error) => toast.error(e.message);
  const onDone = (r: { duplicate?: boolean; intentError?: string | null; workflow?: { error: string | null } }) => {
    if (r.duplicate) toast.info("هذا الحدث عولج من قبل — لم يُكرر التنفيذ");
    else if (r.intentError) toast.warning(`تمت المعالجة بدون تحليل ذكي: ${r.intentError}`);
    else if (r.workflow?.error) toast.warning(`المسار: ${r.workflow.error}`);
    else toast.success("تمت المعالجة");
  };

  return (
    <>
      <Card className="space-y-3 p-4 shadow-sm">
        <h2 className="font-semibold">{t.item} المرتبط</h2>
        <Select value={itemId ?? "none"} onValueChange={(v) => setItem.mutate(v === "none" ? null : v, { onSuccess: () => toast.success("تم الربط"), onError: err })}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">بدون</SelectItem>
            {(items.data ?? []).filter((i) => i.status !== "archived").map((i) => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="text-xs text-muted-foreground">الردود تستخدم معلومات هذا العنصر فقط، ولا تختلط ببيانات عناصر أو نظام آخر.</p>
      </Card>

      <Card className="space-y-3 p-4 shadow-sm">
        <h2 className="font-semibold">المعالجة الذكية</h2>
        <p className="text-xs text-muted-foreground">الإرسال الفعلي للعميل غير متاح في هذه المرحلة. الردود تُنشأ للمراجعة فقط.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" disabled={!lastInbound || proc.isPending}
            onClick={() => proc.mutate({ eventType: "customer_message", messageId: lastInbound!.id, dedupeKey: `msg:${lastInbound!.id}` }, { onSuccess: onDone, onError: err })}>
            معالجة آخر رسالة من العميل
          </Button>
          {paused ? (
            <Confirm trigger={<Button size="sm" variant="outline" disabled={resume.isPending}>استئناف الرد الآلي</Button>} title="استئناف الرد الآلي؟"
              description="سيعود المسار للانتظار ويُعالج الرسائل التالية آليًا."
              onConfirm={() => resume.mutate(undefined, { onSuccess: () => toast.success("تم الاستئناف"), onError: err })} />
          ) : null}
        </div>
        <form className="space-y-2 border-t pt-3" onSubmit={(e) => {
          e.preventDefault();
          proc.mutate({ eventType: "test_message", text: test.trim(), dedupeKey: `test:${crypto.randomUUID()}` }, { onSuccess: (r) => { onDone(r); setTest(""); }, onError: err });
        }}>
          <Field label="رسالة اختبار داخلية (لا تُحفظ كرسالة عميل)">
            <Input value={test} onChange={(e) => setTest(e.target.value)} placeholder="مثال: بكم سعر هذه الخدمة؟" />
          </Field>
          <Button size="sm" type="submit" disabled={!test.trim() || proc.isPending}>{proc.isPending ? "جارٍ المعالجة…" : "تشغيل اختبار"}</Button>
        </form>
      </Card>

      <Card className="space-y-3 p-4 shadow-sm">
        <h2 className="font-semibold">تدخل بشري ورد يدوي</h2>
        <form className="space-y-2" onSubmit={(e) => {
          e.preventDefault();
          manual.mutate({ body: reply.body.trim(), reason: reply.reason.trim() || null }, {
            onSuccess: (r) => { toast.success(r.learningId ? "تم حفظ الرد وتسجيل حالة تعلم للمراجعة" : "تم حفظ الرد (اربط المحادثة بعنصر لتسجيل حالة تعلم)"); setReply({ body: "", reason: "" }); },
            onError: err,
          });
        }}>
          <Textarea placeholder="الرد اليدوي" value={reply.body} onChange={(e) => setReply({ ...reply, body: e.target.value })} />
          <Input placeholder="سبب التدخل (اختياري)" value={reply.reason} onChange={(e) => setReply({ ...reply, reason: e.target.value })} />
          <Button size="sm" type="submit" disabled={!reply.body.trim() || manual.isPending}>حفظ الرد وإيقاف الرد الآلي</Button>
        </form>
      </Card>

      {q.isLoading ? <LoadingState rows={2} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data && (
        <>
          <Card className="space-y-2 p-4 shadow-sm">
            <h2 className="font-semibold">الردود</h2>
            {q.data.drafts.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد ردود بعد.</p> : q.data.drafts.map((d) => <DraftCard key={d.id} d={d} conversationId={conversationId} sendLabel={isTest ? "محاكاة الإرسال (بدون إرسال حقيقي)" : undefined} />)}
          </Card>
          <Card className="space-y-2 p-4 shadow-sm">
            <h2 className="font-semibold">سجل تقييم النية (داخلي — لا يظهر للعميل)</h2>
            {q.data.evaluations.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد تقييمات.</p> : q.data.evaluations.map((e) => (
              <div key={e.id} className="space-y-1 rounded-lg bg-muted/50 p-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <strong>{e.primary_intent ?? "—"}</strong>
                  <Badge variant="outline">{STATE[e.state]}</Badge>
                  <span className="text-xs text-muted-foreground">ثقة {Math.round(Number(e.confidence) * 100)}%</span>
                  {e.changed && <Badge variant="secondary">تغيرت من {e.previous_intent}</Badge>}
                </div>
                {(e.alternatives as { intent: string }[]).length > 0 && <p className="text-xs">بدائل: {(e.alternatives as { intent: string }[]).map((x) => x.intent).join("، ")}</p>}
                {(e.missing_info as string[]).length > 0 && <p className="text-xs text-destructive">ناقص: {(e.missing_info as string[]).join("، ")}</p>}
                {e.next_intent && <p className="text-xs">التالية المحتملة: {e.next_intent}</p>}
                <p className="text-xs text-muted-foreground">{fmtDate(e.created_at)} · {e.provider}</p>
                {q.data.reviews.filter((r) => r.evaluation_id === e.id).map((r) => (
                  <p key={r.id} className="text-xs">تصحيح: {r.estimated_intent ?? "—"} ← <strong>{r.corrected_intent}</strong>{r.note ? ` (${r.note})` : ""} · {fmtDate(r.created_at)}</p>
                ))}
                <IntentCorrection e={e} conversationId={conversationId} />
              </div>
            ))}
          </Card>
          <Card className="space-y-2 p-4 shadow-sm">
            <h2 className="font-semibold">تنفيذ المسارات</h2>
            {q.data.executions.length === 0 ? <p className="text-sm text-muted-foreground">لا يوجد تنفيذ. فعّل مسارًا من صفحة المسارات.</p> : q.data.executions.map((x) => (
              <div key={x.id} className="space-y-1 rounded-lg bg-muted/50 p-2 text-sm">
                <p><strong>{(x.flows as { name: string } | null)?.name}</strong> · {EXEC[x.status]} · الخطوة: {x.current_node} · {x.step_count}/{x.step_budget}</p>
                {x.error && <p className="text-xs text-destructive">{x.error}</p>}
                {[...(x.workflow_execution_steps ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-15).map((st) => (
                  <p key={st.id} className={`text-xs ${st.outcome.includes("fail") || st.outcome === "handoff_rejected" ? "text-destructive" : "text-muted-foreground"}`}>{fmtDate(st.created_at)} · {st.node_id} · {OUTCOME[st.outcome] ?? st.outcome}{st.reason ? ` — ${st.reason}` : ""}</p>
                ))}
              </div>
            ))}
          </Card>
        </>
      )}
    </>
  );
}

function DraftCard({ d, conversationId, sendLabel }: { d: ReplyDraft; conversationId: string; sendLabel?: string | undefined }) {
  const s = useScope();
  const review = useReviewDraft(s, conversationId);
  const send = useSendDraft(s);
  const [edit, setEdit] = useState<string | null>(null);
  const open = d.status === "needs_review" || d.status === "draft";
  const err = (e: Error) => toast.error(e.message);
  return (
    <div className="space-y-1 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap gap-1">
        <Badge variant={d.status === "needs_review" ? "destructive" : "secondary"}>{DRAFT[d.status]}</Badge>
        <Badge variant="outline">{MODE[d.mode]}</Badge>
        <Badge variant="outline">{d.origin === "manual" ? "يدوي" : "المحرك"}</Badge>
      </div>
      {edit != null ? <Textarea value={edit} onChange={(e) => setEdit(e.target.value)} /> : d.body ? <p className="whitespace-pre-wrap">{d.body}</p> : null}
      {originalHoldReason(d.hold_reason) && <p className="text-xs text-muted-foreground">{d.origin === "manual" ? "سبب التدخل" : "سبب التعليق"}: {originalHoldReason(d.hold_reason)}</p>}
      {(d.sources as { title: string }[]).length > 0 && <p className="text-xs text-muted-foreground">المصادر: {(d.sources as { title: string }[]).map((x) => x.title).join("، ")}</p>}
      <p className="text-xs text-muted-foreground">أُنشئ {fmtDate(d.created_at)}{d.approved_at ? ` · اعتُمد ${fmtDate(d.approved_at)}` : ""}{d.sent_at ? ` · أُرسل ${fmtDate(d.sent_at)}` : ""}</p>
      {d.status === "approved" && (
        <Button size="sm" disabled={send.isPending} onClick={() => send.mutate(d.id, {
          onSuccess: (r) => {
            const st = (r as { status: string; error?: string | null }).status;
            if (st === "simulated") toast.success("تمت محاكاة الإرسال — لم تُرسل أي رسالة حقيقية");
            else if (st === "accepted") toast.success("أكدت المنصة استلام الرسالة");
            else if (st === "no_channel") toast.error("المحادثة ليست على قناة مربوطة");
            else toast.error(`لم يُرسل: ${(r as { error?: string | null }).error ?? st}`);
          }, onError: err,
        })}>{sendLabel ?? "إرسال عبر القناة"}</Button>
      )}
      {open && d.body && (
        <div className="flex flex-wrap gap-2">
          {edit != null ? (
            <Button size="sm" disabled={!edit.trim()} onClick={() => review.mutate({ id: d.id, status: "approved", body: edit.trim() }, { onSuccess: () => { setEdit(null); toast.success("تم الاعتماد"); }, onError: err })}>حفظ واعتماد</Button>
          ) : (
            <>
              <Button size="sm" onClick={() => review.mutate({ id: d.id, status: "approved" }, { onSuccess: () => toast.success("تم الاعتماد (لم يُرسل)"), onError: err })}>اعتماد</Button>
              <Button size="sm" variant="outline" onClick={() => setEdit(d.body)}>تعديل</Button>
            </>
          )}
          <Button size="sm" variant="ghost" onClick={() => review.mutate({ id: d.id, status: "cancelled" }, { onSuccess: () => toast.success("تم الإلغاء"), onError: err })}>إلغاء</Button>
        </div>
      )}
    </div>
  );
}

function IntentCorrection({ e, conversationId }: { e: IntentEval; conversationId: string }) {
  const s = useScope();
  const review = useReviewIntent(s, conversationId);
  const [open, setOpen] = useState(false);
  const [intent, setIntent] = useState("");
  const [note, setNote] = useState("");
  if (!open) return <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => setOpen(true)}>تصحيح النية</Button>;
  return (
    <div className="space-y-2 border-t pt-2">
      <Select value={intent} onValueChange={setIntent}>
        <SelectTrigger aria-label="النية الصحيحة"><SelectValue placeholder="اختر النية الصحيحة" /></SelectTrigger>
        <SelectContent>{INTENT_VOCAB[s.system].filter((i) => i !== e.primary_intent).map((i) => <SelectItem key={i} value={i}>{i}</SelectItem>)}</SelectContent>
      </Select>
      <Input placeholder="سبب التصحيح" value={note} onChange={(ev) => setNote(ev.target.value)} />
      <div className="flex gap-2">
        <Button size="sm" disabled={!intent || !note.trim() || review.isPending}
          onClick={() => review.mutate({ evaluationId: e.id, correctedIntent: intent, note: note.trim() }, {
            onSuccess: () => { toast.success("تم حفظ التصحيح — التقييم الأصلي محفوظ"); setOpen(false); setIntent(""); setNote(""); },
            onError: (er) => toast.error(er.message),
          })}>حفظ التصحيح</Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>إلغاء</Button>
      </div>
    </div>
  );
}
