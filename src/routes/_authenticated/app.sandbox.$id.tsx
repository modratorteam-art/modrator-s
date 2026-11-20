import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { useUpdateConversation } from "@/lib/crm";
import { useResumeAutomation } from "@/lib/engine";
import { AutoReplySwitch, ChatScreen, Composer, MessageMedia } from "@/components/app/chat";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { testCardsUsedQuery, testItemsUsedQuery, testConversationQuery, testReviewsQuery, useReviewTestReply, useSendTestMessage } from "@/lib/sandbox";
import { guidanceQuery, type CardDraft } from "@/lib/guidance";
import { catalogListQuery } from "@/lib/catalog";
import { Button } from "@/components/ui/button";
import { CardEditor, emptyCard } from "@/components/app/guidance-card-editor";
import { LoadingState, ErrorState, EmptyState } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/sandbox/$id")({
  head: () => ({
    meta: [
      { title: "محادثة تجريبية — Modrator" },
      { name: "description", content: "تحدث مع Modrator كأنك العميل" },
      { property: "og:title", content: "محادثة تجريبية — Modrator" },
      { property: "og:description", content: "تحدث مع Modrator كأنك العميل" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: TestChat,
});

function TestChat() {
  const { id } = Route.useParams();
  const s = useScope();
  const q = useQuery({ ...testConversationQuery(s, id), refetchInterval: 4000 });
  const reviews = useQuery(testReviewsQuery(s, id));
  const review = useReviewTestReply(s, id);
  const guidance = useQuery(guidanceQuery(s));
  const items = useQuery(catalogListQuery(s));
  const send = useSendTestMessage(s, id);
  const used = useQuery({ ...testCardsUsedQuery(s, id), refetchInterval: 4000 });
  const itemsUsed = useQuery({ ...testItemsUsedQuery(s, id), refetchInterval: 4000 });
  const update = useUpdateConversation(s, id);
  const resume = useResumeAutomation(s, id);
  const navigate = useNavigate();
  const [fix, setFix] = useState<{ messageId: string; question: string; reply: string } | null>(null);

  if (q.isLoading) return <div className="fixed inset-0 bg-background p-4"><LoadingState /></div>;
  if (q.error || !q.data) return <div className="fixed inset-0 bg-background p-4"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  const c = q.data.conversation;
  if (!c) return <div className="fixed inset-0 bg-background p-4"><EmptyState title="المحادثة غير موجودة" action={<Link to="/app/sandbox" className="text-link">العودة</Link>} /></div>;
  const wa = c.channel === "whatsapp";
  const canEdit = s.role === "owner" || s.role === "admin";
  const msgs = q.data.messages;
  const visible = msgs.filter((m) => m.direction !== "note");

  const toggleAuto = (on: boolean) =>
    on
      ? resume.mutate(undefined, { onSuccess: () => toast.success("تم تشغيل الرد الآلي لهذه المحادثة"), onError: (e) => toast.error(e.message) })
      : update.mutate({ auto_reply_paused: true }, { onSuccess: () => toast.success("تم إيقاف الرد الآلي لهذه المحادثة"), onError: (e) => toast.error(e.message) });
  const approve = (messageId: string) =>
    review.mutate({ messageId, verdict: "approved" }, { onSuccess: () => toast.success("تم اعتماد الرد"), onError: (e) => toast.error(e.message) });
  const openFix = (i: number) => {
    const m = visible[i];
    if (!m) return;
    const q0 = [...visible.slice(0, i)].reverse().find((x) => x.direction === "inbound");
    const ids = (q0 && used.data?.[q0.id]) || [];
    const itemIds = (q0 && itemsUsed.data?.[q0.id]) || [];
    if (ids.length) { navigate({ to: "/app/guidance", search: itemIds.length ? { cards: ids.join(","), withItem: "1" } : { cards: ids.join(",") } }); return; }
    if (itemIds[0]) { navigate({ to: "/app/catalog/$id", params: { id: itemIds[0] } }); return; }
    setFix({ messageId: m.id, question: q0?.body ?? "", reply: m.body });
  };
  const draft: CardDraft = { ...emptyCard, item_ids: c.item_id ? [c.item_id] : [] };

  return (
    <ChatScreen
      scrollKey={`${visible.length}-${send.isPending}`}
      header={
        <>
          <Link to="/app/sandbox" aria-label="رجوع" className="rounded-md p-1"><ArrowRight className="size-5" /></Link>
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">Modrator</p>
            <p className="truncate text-xs text-muted-foreground">محادثة تجريبية — {wa ? "WhatsApp" : "Messenger"}</p>
          </div>
          <AutoReplySwitch on={!c.auto_reply_paused} busy={update.isPending || resume.isPending} onChange={toggleAuto} />
        </>
      }
      composer={
        <Composer workspaceId={s.workspaceId} conversationId={c.id} busy={send.isPending}
          onSend={(text, attachments) => send.mutateAsync({ text, attachments })} />
      }
    >
          {visible.map((m, i) => {
            const mine = m.direction === "inbound";
            const verdict = reviews.data?.[m.id];
            return (
              <div key={m.id} className={`flex flex-col ${mine ? "items-start" : "items-end"}`}>
                <div className={`max-w-[80%] whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm ${mine ? (wa ? "bg-wa-bubble text-foreground" : "bg-ms text-ms-foreground") : "bg-muted"}`}>
                  <MessageMedia value={m.attachments} />
                  {m.body}
                </div>
                {!mine && (
                  <div className="mt-1 flex h-7 items-center gap-1">
                    {verdict === "approved" && <span className="text-xs font-semibold text-brand">✓ معتمد</span>}
                    {verdict === "needs_edit" && <span className="text-xs text-muted-foreground">عُدّل ببطاقة توجيه</span>}
                    {verdict !== "approved" && <Button size="sm" variant="outline" className="h-7 px-2 text-xs" disabled={review.isPending} onClick={() => approve(m.id)}>معتمد</Button>}
                    {canEdit && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => openFix(i)}>تعديل</Button>}
                  </div>
                )}
              </div>
            );
          })}
          {send.isPending && <div className="flex justify-end"><div className="rounded-2xl bg-muted px-3 py-2 text-sm text-muted-foreground">يكتب…</div></div>}

      {fix && guidance.data && (
        <CardEditor draft={draft} situations={guidance.data.situations} cards={guidance.data.cards}
          items={(items.data ?? []).map((i) => ({ id: i.id, name: i.name }))}
          onClose={() => setFix(null)}
          onSaved={() => review.mutate({ messageId: fix.messageId, verdict: "needs_edit" })}
          context={
            <div className="space-y-1 rounded-lg border bg-muted/40 p-3 text-sm">
              {fix.question && <p><span className="font-semibold">سؤال العميل: </span>{fix.question}</p>}
              <p><span className="font-semibold">رد النظام: </span>{fix.reply}</p>
              <p className="text-xs text-muted-foreground">اكتب كيف يجب أن يتصرف النظام في هذه الحالة، ثم أعد السؤال لتجربة الرد الجديد.</p>
            </div>
          } />
      )}
    </ChatScreen>
  );
}
