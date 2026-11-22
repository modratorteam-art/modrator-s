import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { knowledgeThreadsQuery, knowledgeMessagesQuery, threadConversationQuery, engagedThreadsQuery, type KMessage } from "@/lib/knowledge-review";
import { createKnowledgeThread, sendKnowledgeMessage, syncKnowledgeTopics, setKnowledgeThreadStatus } from "@/lib/knowledge.functions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ChatScreen, Composer, MessageMedia } from "@/components/app/chat";
import { ArrowRight, Clock, MessageSquareText, RotateCw } from "lucide-react";
import type { Attachment } from "@/core/media";
import { KnowledgeApprovals } from "@/components/app/knowledge-approvals";
import { InlineProposals } from "@/components/app/inline-proposals";
import { PageHeader, LoadingState, ErrorState } from "@/components/app/states";

const T = "المساعد الذكي — Modrator";
const D = "تحدث مع المساعد لتطوير معرفة متجرك؛ كل تغيير يصبح مقترحًا ينتظر اعتمادك.";
export const Route = createFileRoute("/_authenticated/app/knowledge/assistant")({
  head: () => ({ meta: [{ title: T }, { name: "description", content: D }, { property: "og:title", content: T }, { property: "og:description", content: D }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: AssistantPage,
});

function AssistantPage() {
  const s = useScope();
  const qc = useQueryClient();
  const threads = useQuery(knowledgeThreadsQuery(s));
  const [active, setActive] = useState<string | null>(null);
  const [tab, setTab] = useState<"assistant" | "approvals">("assistant");
  const sync = useServerFn(syncKnowledgeTopics);

  // Automatic discovery: every visit quietly opens threads for new unanswered questions/conflicts (deduped server-side).
  useEffect(() => {
    sync({ data: { workspaceId: s.workspaceId } }).then((r) => { if (r.created) qc.invalidateQueries({ queryKey: ["knowledge-threads"] }); }).catch(() => {});
  }, [s.workspaceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const engaged = useQuery(engagedThreadsQuery(s));
  const talked = (id: string) => engaged.data?.has(id) ?? false;
  // Suggested = system topics the owner hasn't written in yet; once they write, the thread moves to "your conversations".
  const topics = (threads.data ?? []).filter((t) => t.origin === "operational" && t.status === "open" && !talked(t.id));
  const mine = (threads.data ?? []).filter((t) => talked(t.id) && t.status !== "closed");
  const current = (threads.data ?? []).find((t) => t.id === active) ?? null;
  const setStatus = useServerFn(setKnowledgeThreadStatus);
  const toggle = async (id: string, resolved: boolean) => {
    try {
      await setStatus({ data: { workspaceId: s.workspaceId, threadId: id, status: resolved ? "open" : "resolved" } });
      await qc.invalidateQueries({ queryKey: ["knowledge-threads"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر التحديث"); }
  };
  const create = useServerFn(createKnowledgeThread);
  const [creating, setCreating] = useState(false);
  const startNew = async () => {
    setCreating(true);
    try {
      const r = await create({ data: { workspaceId: s.workspaceId } });
      await qc.invalidateQueries({ queryKey: ["knowledge-threads"] });
      setActive(r.id);
    } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر فتح محادثة"); }
    finally { setCreating(false); }
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4 overflow-hidden">
      <PageHeader title="المساعد الذكي" subtitle={D} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={tab === "assistant" ? "default" : "outline"} onClick={() => { setTab("assistant"); setActive(null); }}>المساعد الذكي</Button>
        <Button size="sm" variant={tab === "approvals" ? "default" : "outline"} onClick={() => { setTab("approvals"); setActive(null); }}>تحتاج اعتماد</Button>
      </div>
      {current ? (
        <Thread
          threadId={current.id}
          title={current.title === "محادثة جديدة" ? "محادثة جديدة" : current.title.replace(/^سؤال عميل ما لقيناش له رد:\s*/, "")}
          originRef={current.origin_ref}
          resolved={current.status === "resolved"}
          canToggle={talked(current.id)}
          onToggle={() => toggle(current.id, current.status === "resolved")}
          onBack={() => setActive(null)}
        />
      ) : tab === "approvals" ? <KnowledgeApprovals /> : threads.isLoading ? <LoadingState /> : threads.error ? <ErrorState error={threads.error} /> : (
        <div className="space-y-4">
        <Card className="space-y-3 p-4">
          <p className="font-medium">موضوعات مقترحة من محادثات العملاء</p>
          {topics.length ? (
            <ul className="divide-y divide-border">
              {topics.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setActive(t.id)} className="flex w-full min-w-0 items-start gap-2 py-3 text-start text-sm hover:text-primary">
                    <span className="mt-1.5 size-2 shrink-0 rounded-full bg-gold" aria-hidden />
                    <span className="min-w-0 flex-1 break-words font-medium">{t.title.replace(/^سؤال عميل ما لقيناش له رد:\s*/, "")}</span>
                    <span className="shrink-0 rounded-full bg-gold px-2 py-0.5 text-xs text-foreground">جديد</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted-foreground">مفيش موضوعات محتاجة ردك دلوقتي.</p>}
        </Card>
        <Card className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="font-medium">محادثاتك مع المساعد</p>
            <Button size="sm" onClick={startNew} disabled={creating}>{creating ? "جارٍ الفتح…" : "+ محادثة جديدة"}</Button>
          </div>
          <p className="text-xs text-muted-foreground">نبّه المساعد على معلومة، أو اطلب تصحيح رد كان خطأ.</p>
          {mine.length ? (
            <ul className="divide-y divide-border">
              {mine.map((t) => (
                <li key={t.id}>
                  <button type="button" onClick={() => setActive(t.id)} className="flex w-full min-w-0 items-start justify-between gap-2 py-3 text-start text-sm hover:text-primary">
                    <span className="min-w-0 break-words">{t.title.replace(/^سؤال عميل ما لقيناش له رد:\s*/, "")}</span>
                    <StatusBadge resolved={t.status === "resolved"} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
        </div>
      )}
    </div>
  );
}

function StatusBadge({ resolved }: { resolved: boolean }) {
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${resolved ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"}`}>{resolved ? "تم الحل" : "مفتوحة"}</span>;
}

function CustomerChatLink({ originRef }: { originRef: string | null | undefined }) {
  const s = useScope();
  const conv = useQuery(threadConversationQuery(s, originRef));
  if (!conv.data) return null;
  return (
    <Button asChild variant="ghost" size="icon" className="shrink-0" aria-label="افتح محادثة العميل الأصلية" title="افتح محادثة العميل الأصلية">
      <Link to="/app/conversations/$id" params={{ id: conv.data }}><MessageSquareText className="size-5" /></Link>
    </Button>
  );
}

/** A message shown instantly while the server stores it and prepares the reply. */
type Pending = { key: string; text: string; attachments: Attachment[]; state: "sending" | "failed"; at: number };
/** How long we keep waiting for a stored message/reply before offering a retry. */
const WAIT_MS = 120_000;

function Thread({ threadId, title, originRef, resolved, canToggle, onToggle, onBack }: {
  threadId: string; title: string; originRef: string | null | undefined; resolved: boolean; canToggle: boolean; onToggle: () => void; onBack: () => void;
}) {
  const s = useScope();
  const qc = useQueryClient();
  const send = useServerFn(sendKnowledgeMessage);
  // Messages appear the moment the owner taps send; the server does the slow work in the background.
  const [pending, setPending] = useState<Pending[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const recentOwner = (list: KMessage[] | undefined) => {
    const last = list?.[list.length - 1];
    return !!last && last.role === "owner" && Date.now() - new Date(last.created_at).getTime() < WAIT_MS;
  };
  const msgs = useQuery({
    ...knowledgeMessagesQuery(s, threadId),
    // Poll only while a reply is on its way.
    refetchInterval: (q) => (pending.some((p) => p.state === "sending") || recentOwner(q.state.data) ? 2000 : false),
  });
  const serverKeys = new Set((msgs.data ?? []).map((m) => m.client_key).filter(Boolean));
  const shown = pending.filter((p) => !serverKeys.has(p.key));
  const waiting = shown.some((p) => p.state === "sending") || recentOwner(msgs.data);

  // Drop optimistic bubbles once the stored message arrives; mark ones that never arrive as failed.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    setPending((list) => {
      const next = list.filter((p) => !serverKeys.has(p.key)).map((p) => (p.state === "sending" && now - p.at > WAIT_MS ? { ...p, state: "failed" as const } : p));
      return next.length === list.length && next.every((p, i) => p === list[i]) ? list : next;
    });
  }, [msgs.data, now]); // eslint-disable-line react-hooks/exhaustive-deps

  // Announce new proposals when a reply carrying them arrives.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!msgs.data) return;
    if (!seen.current) { seen.current = new Set(msgs.data.map((m) => m.id)); return; }
    for (const m of msgs.data) {
      if (seen.current.has(m.id)) continue;
      seen.current.add(m.id);
      const n = Array.isArray(m.meta?.proposals) ? m.meta.proposals.length : 0;
      if (m.role === "assistant" && n) toast.success(`تم تجهيز ${n} مقترح — راجعه في الشات`);
    }
    qc.invalidateQueries({ queryKey: ["knowledge-threads"] });
    qc.invalidateQueries({ queryKey: ["knowledge-engaged"] });
  }, [msgs.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const dispatch = (p: Pending) => {
    send({ data: { workspaceId: s.workspaceId, threadId, text: p.text, clientKey: p.key, attachments: p.attachments.map(({ kind, path, mime }) => ({ kind, path, mime })) } })
      .then(() => qc.invalidateQueries({ queryKey: ["knowledge-messages"] }))
      .catch(() => setPending((list) => list.map((x) => (x.key === p.key ? { ...x, state: "failed" } : x))));
  };
  const submit = async (text: string, attachments: Attachment[]) => {
    const p: Pending = { key: crypto.randomUUID(), text, attachments, state: "sending", at: Date.now() };
    setPending((list) => [...list, p]);
    dispatch(p);
  };
  const retry = (p: Pending) => {
    const again = { ...p, state: "sending" as const, at: Date.now() };
    setPending((list) => list.map((x) => (x.key === p.key ? again : x)));
    dispatch(again);
  };

  const header = (
    <>
      <Button variant="secondary" size="sm" onClick={onBack} className="shrink-0 gap-1 font-semibold">
        <ArrowRight className="size-5" /> الموضوعات
      </Button>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{title}</p>
        <p className="text-xs text-muted-foreground">المساعد الذكي · {resolved ? "تم الحل" : "مفتوحة"}</p>
      </div>
      <CustomerChatLink originRef={originRef} />
      {canToggle ? (
        <Button size="sm" variant={resolved ? "outline" : "default"} onClick={onToggle} className="shrink-0">{resolved ? "إعادة فتح" : "تم الحل ✓"}</Button>
      ) : null}
    </>
  );

  return (
    <ChatScreen
      header={header}
      scrollKey={`${msgs.data?.length ?? 0}:${shown.length}:${waiting}`}
      composer={<Composer workspaceId={s.workspaceId} conversationId={`knowledge/${threadId}`} busy={false} enterSends={false} placeholder="اكتب رسالتك، أو ابعت صورة أو تسجيل صوتي…" onSend={submit} />}
    >
      {msgs.isLoading ? <LoadingState /> : msgs.data?.length ? msgs.data.map((m) => (
        <div
          key={m.id}
          className={`max-w-[85%] whitespace-pre-wrap break-words rounded-2xl border px-3 py-2 text-sm shadow-sm ${
            m.role === "owner" ? "self-start rounded-tr-sm bg-primary/10" : m.role === "system" ? "self-center bg-destructive/10 text-center" : "self-end rounded-tl-sm bg-card"
          }`}
        >
          <p className="mb-1 text-xs text-muted-foreground">{m.role === "owner" ? "أنت" : m.role === "assistant" ? "المساعد" : "النظام"}</p>
          <MessageMedia value={m.meta?.attachments} />
          {m.meta?.attachments ? m.meta.text : m.body}
          {m.role === "assistant" && Array.isArray(m.meta?.proposals) && m.meta.proposals.length ? <InlineProposals ids={m.meta.proposals as string[]} /> : null}
        </div>
      )) : !shown.length ? <p className="self-center rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground">اكتب ما تريد تنبيه المساعد عليه أو تصحيحه</p> : null}
      {shown.map((p) => (
        <div key={p.key} className="max-w-[85%] self-start whitespace-pre-wrap break-words rounded-2xl rounded-tr-sm border bg-primary/10 px-3 py-2 text-sm shadow-sm">
          <p className="mb-1 text-xs text-muted-foreground">أنت</p>
          <MessageMedia value={p.attachments} />
          {p.text}
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            {p.state === "sending" ? <><Clock className="size-3" /> جارٍ الإرسال</> : (
              <button type="button" onClick={() => retry(p)} className="flex items-center gap-1 font-medium text-destructive">
                <RotateCw className="size-3" /> لم تُرسل — اضغط لإعادة المحاولة
              </button>
            )}
          </p>
        </div>
      ))}
      {waiting ? (
        <div className="self-end rounded-2xl rounded-tl-sm border bg-card px-3 py-2 text-sm text-muted-foreground shadow-sm" aria-live="polite">
          المساعد بيكتب<span className="animate-pulse">…</span>
        </div>
      ) : null}
    </ChatScreen>
  );
}
