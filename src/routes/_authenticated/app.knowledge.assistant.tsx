import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { knowledgeThreadsQuery, knowledgeMessagesQuery, threadConversationQuery, engagedThreadsQuery } from "@/lib/knowledge-review";
import { createKnowledgeThread, sendKnowledgeMessage, syncKnowledgeTopics, setKnowledgeThreadStatus } from "@/lib/knowledge.functions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { KnowledgeApprovals } from "@/components/app/knowledge-approvals";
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
      {tab === "approvals" ? <KnowledgeApprovals /> : current ? (
        <div className="space-y-3">
          <Button variant="ghost" size="sm" onClick={() => setActive(null)}>→ رجوع للموضوعات</Button>
          <p className="break-words text-sm font-medium">{current.title === "محادثة جديدة" ? "محادثة جديدة — اكتب ما تريد تنبيه المساعد عليه أو تصحيحه" : current.title}</p>
          {talked(current.id) ? (
            <div className="flex items-center justify-between gap-2">
              <StatusBadge resolved={current.status === "resolved"} />
              <Button size="sm" variant="outline" onClick={() => toggle(current.id, current.status === "resolved")}>{current.status === "resolved" ? "إعادة فتح" : "تم الحل ✓"}</Button>
            </div>
          ) : null}
          <CustomerChatLink originRef={current.origin_ref} />
          <Thread threadId={current.id} />
        </div>
      ) : threads.isLoading ? <LoadingState /> : threads.error ? <ErrorState error={threads.error} /> : (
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
    <Button asChild variant="outline" size="sm" className="w-full">
      <Link to="/app/conversations/$id" params={{ id: conv.data }}>افتح محادثة العميل الأصلية</Link>
    </Button>
  );
}

function Thread({ threadId }: { threadId: string }) {
  const s = useScope();
  const qc = useQueryClient();
  const msgs = useQuery(knowledgeMessagesQuery(s, threadId));
  const send = useServerFn(sendKnowledgeMessage);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      const r = await send({ data: { workspaceId: s.workspaceId, threadId, text, clientKey: crypto.randomUUID() } });
      setText("");
      if (r.status === "ok" && r.proposals) toast.success(`تم إنشاء ${r.proposals} مقترح في مركز المراجعة`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الإرسال"); }
    finally { setBusy(false); await qc.invalidateQueries({ queryKey: ["knowledge-messages"] }); await qc.invalidateQueries({ queryKey: ["knowledge-threads"] }); await qc.invalidateQueries({ queryKey: ["knowledge-engaged"] }); }
  };

  return (
    <Card className="flex flex-col gap-3 p-4">
      <div className="max-h-[60vh] space-y-2 overflow-y-auto">
        {msgs.isLoading ? <LoadingState /> : msgs.data?.map((m) => (
          <div key={m.id} className={`whitespace-pre-wrap rounded-md p-3 text-sm ${m.role === "owner" ? "bg-primary/10" : m.role === "system" ? "bg-destructive/10" : "bg-muted"}`}>
            <p className="mb-1 text-xs text-muted-foreground">{m.role === "owner" ? "أنت" : m.role === "assistant" ? "المساعد" : "النظام"}</p>
            {m.body}
          </div>
        ))}
      </div>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="اكتب رسالتك…" rows={3} />
      <Button onClick={submit} disabled={busy || !text.trim()}>{busy ? "جارٍ الإرسال…" : "إرسال"}</Button>
    </Card>
  );
}
