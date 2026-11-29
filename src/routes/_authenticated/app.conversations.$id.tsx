import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowRight, PanelLeft } from "lucide-react";
import { useScope } from "@/lib/scope";
import { conversationQuery, useAddNote, useUpdateConversation } from "@/lib/crm";
import { useManualReply, useResumeAutomation } from "@/lib/engine";
import { useSendDraft } from "@/lib/integrations";
import { SYSTEMS } from "@/lib/systems";
import { CHANNEL, CONV_STATUS, fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { EnginePanel } from "@/components/app/engine-panel";
import { AutoReplySwitch, ChatScreen, Composer, MessageMedia } from "@/components/app/chat";
import { LoadingState, ErrorState, EmptyState, Confirm } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/conversations/$id")({
  head: () => ({
    meta: [
      { title: "تفاصيل المحادثة — Modrator" },
      { name: "description", content: "رسائل المحادثة وحالتها" },
      { property: "og:title", content: "تفاصيل المحادثة — Modrator" },
      { property: "og:description", content: "رسائل المحادثة وحالتها" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ConversationPage,
});

const EVENT: Record<string, string> = {
  status_changed: "تغيير الحالة",
  auto_reply_paused: "إيقاف الرد الآلي",
  auto_reply_resumed: "استئناف الرد الآلي",
};

function ConversationPage() {
  const { id } = Route.useParams();
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery({ ...conversationQuery(s, id), refetchInterval: 5000 });
  const update = useUpdateConversation(s, id);
  const resume = useResumeAutomation(s, id);
  const manual = useManualReply(s, id);
  const sendDraft = useSendDraft(s);
  const addNote = useAddNote(s, id);
  const [note, setNote] = useState("");
  const [details, setDetails] = useState(false);

  if (isLoading) return <div className="fixed inset-0 bg-background p-4"><LoadingState /></div>;
  if (error || !data) return <div className="fixed inset-0 bg-background p-4"><ErrorState error={error} onRetry={() => refetch()} /></div>;
  const c = data.conversation;
  if (!c) return <div className="fixed inset-0 bg-background p-4"><EmptyState title="المحادثة غير موجودة في هذا النظام" action={<Link to="/app/conversations" className="text-link">العودة للمحادثات</Link>} /></div>;

  const run = (v: Parameters<typeof update.mutate>[0], msg: string) =>
    update.mutate(v, { onSuccess: () => toast.success(msg), onError: (e) => toast.error(`فشل الحفظ: ${e.message}`) });
  const toggleAuto = (on: boolean) =>
    on
      ? resume.mutate(undefined, { onSuccess: () => toast.success("تم تشغيل الرد الآلي لهذه المحادثة"), onError: (e) => toast.error(e.message) })
      : run({ auto_reply_paused: true }, "تم إيقاف الرد الآلي لهذه المحادثة");
  const messages = data.messages ?? [];

  return (
    <ChatScreen
      scrollKey={messages.length}
      header={
        <>
          <Link to="/app/conversations" aria-label="رجوع" className="rounded-md p-1"><ArrowRight className="size-5" /></Link>
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">{c.customers?.name ?? "عميل غير معروف"}</p>
            <p className="truncate text-xs text-muted-foreground">{CHANNEL[c.channel]} · {CONV_STATUS[c.status]}</p>
          </div>
          <AutoReplySwitch on={!c.auto_reply_paused} busy={update.isPending || resume.isPending} onChange={toggleAuto} />
          <Button size="icon" variant="ghost" aria-label="تفاصيل المحادثة" onClick={() => setDetails(true)}><PanelLeft /></Button>
        </>
      }
      composer={
        <Composer workspaceId={s.workspaceId} conversationId={c.id} busy={manual.isPending || sendDraft.isPending} placeholder="اكتب ردًا للعميل…"
          onSend={async (body, attachments) => {
            const r = await manual.mutateAsync({ body, reason: null, attachments });
            const out = await sendDraft.mutateAsync(r.draftId) as { status?: string; error?: string | null } | undefined;
            if (out?.status && !["accepted", "sent", "simulated"].includes(out.status)) toast.warning(`لم يُرسل الرد: ${out.error ?? out.status}`);
          }} />
      }
    >
      {c.auto_reply_paused && c.pause_reason && (
        <div role="alert" className="space-y-2 rounded-md border border-destructive/40 bg-destructive/10 p-3">
          <p className="font-semibold text-destructive">توقف الرد الآلي · {c.customers?.name ?? 'العميل'}</p>
          <p className="break-words text-sm">{c.pause_reason}</p>
          <Button size="sm" variant="outline" onClick={() => setDetails(true)}>مراجعة السبب والإجراء</Button>
        </div>
      )}
      {data.heldDrafts.map(draft => (
        <div key={draft.id} role="alert" className="space-y-2 rounded-md border border-brand/40 bg-brand/10 p-3">
          <p className="font-semibold">معلومات ناقصة · {c.customers?.name ?? 'العميل'}</p>
          <p className="break-words text-sm">{draft.hold_reason ?? draft.body}</p>
          <Button size="sm" variant="outline" asChild><Link to="/app/guidance2">استكمال بطاقات الرد ومرفقاتها</Link></Button>
        </div>
      ))}
      {messages.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">لا توجد رسائل.</p> : messages.map((m) => (
        <div key={m.id} className={`max-w-[85%] rounded-xl p-3 text-sm ${
          m.direction === "inbound" ? "self-start bg-muted" : m.direction === "note" ? "self-center border border-dashed bg-accent/40" : "self-end bg-brand/10"
        }`}>
          {m.direction === "note" && <p className="mb-1 text-xs font-semibold">ملاحظة داخلية</p>}
          <MessageMedia value={m.attachments} />
          {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
          <p className="mt-1 text-xs text-muted-foreground">{fmtDate(m.created_at)}</p>
        </div>
      ))}

      <Sheet open={details} onOpenChange={setDetails}>
        <SheetContent side="left" className="w-full space-y-4 overflow-y-auto sm:max-w-md" dir="rtl">
          <SheetHeader><SheetTitle>تفاصيل المحادثة</SheetTitle></SheetHeader>
          <Card className="space-y-2 p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold">{c.customers?.name ?? "عميل غير معروف"}</h2>
              <Badge variant={c.status === "needs_human" ? "destructive" : "secondary"}>{CONV_STATUS[c.status]}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">{c.subject ?? "بدون موضوع"} · {CHANNEL[c.channel]}</p>
            {c.customers && <Link to="/app/customers/$id" params={{ id: c.customers.id }} className="text-sm text-link">ملف العميل</Link>}
            <div className="flex flex-wrap gap-2 pt-2">
              {c.status !== "open" && <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => run({ status: "open" }, "تم فتح المحادثة")}>فتح</Button>}
              {c.status !== "closed" && (
                <Confirm trigger={<Button size="sm" variant="outline">إغلاق</Button>} title="إغلاق المحادثة؟" onConfirm={() => run({ status: "closed" }, "تم إغلاق المحادثة")} />
              )}
            </div>
          </Card>
          <EnginePanel conversationId={c.id} itemId={c.item_id} paused={c.auto_reply_paused}
            lastInbound={[...messages].reverse().find((m) => m.direction === "inbound") ?? null} />
          <Card className="space-y-2 p-4 shadow-sm">
            <h2 className="font-semibold">ملاحظة داخلية</h2>
            <Textarea placeholder="ملاحظة داخلية (لا تُرسل للعميل)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" disabled={!note.trim() || addNote.isPending}
              onClick={() => addNote.mutate(note.trim(), {
                onSuccess: () => { setNote(""); toast.success("تم حفظ الملاحظة"); },
                onError: (e) => toast.error(`فشل الحفظ: ${e.message}`),
              })}>حفظ ملاحظة</Button>
          </Card>
          <Card className="space-y-2 p-4 shadow-sm">
            <h2 className="font-semibold">سجل التغييرات</h2>
            {(data.events ?? []).length === 0 ? <p className="text-sm text-muted-foreground">لا توجد تغييرات مسجلة.</p> :
              (data.events ?? []).map((e) => (
                <p key={e.id} className="text-sm"><span className="text-muted-foreground">{fmtDate(e.created_at)}</span> — {EVENT[e.event] ?? e.event}</p>
              ))}
          </Card>
        </SheetContent>
      </Sheet>
    </ChatScreen>
  );
}
