import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { knowledgeThreadsQuery, knowledgeMessagesQuery } from "@/lib/knowledge-review";
import { createKnowledgeThread, sendKnowledgeMessage, syncKnowledgeTopics } from "@/lib/knowledge.functions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader, LoadingState, ErrorState, EmptyState } from "@/components/app/states";

const T = "مساعد تطوير المعرفة — Modrator";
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
  const create = useServerFn(createKnowledgeThread);
  const sync = useServerFn(syncKnowledgeTopics);
  const threadId = active ?? threads.data?.[0]?.id ?? null;

  const newThread = async () => {
    try { const r = await create({ data: { workspaceId: s.workspaceId } }); await qc.invalidateQueries({ queryKey: ["knowledge-threads"] }); setActive(r.id); }
    catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الإنشاء"); }
  };
  const syncTopics = async () => {
    try { const r = await sync({ data: { workspaceId: s.workspaceId } }); toast.success(`تمت إضافة ${r.created} موضوع`); await qc.invalidateQueries({ queryKey: ["knowledge-threads"] }); }
    catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الفحص"); }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="مساعد تطوير المعرفة" subtitle={D} />
      <div className="flex flex-wrap gap-2">
        <Button onClick={newThread}>محادثة جديدة</Button>
        <Button variant="outline" onClick={syncTopics}>اكتشف الموضوعات الناقصة</Button>
        <Button variant="ghost" asChild><Link to="/app/knowledge/review">مركز مراجعة المعرفة</Link></Button>
      </div>
      {threads.isLoading ? <LoadingState /> : threads.error ? <ErrorState error={threads.error} /> : (
        <div className="grid gap-4 md:grid-cols-[220px_1fr]">
          <Card className="space-y-1 p-2">
            {threads.data?.length ? threads.data.map((t) => (
              <Button key={t.id} variant={t.id === threadId ? "secondary" : "ghost"} className="w-full justify-start truncate" onClick={() => setActive(t.id)}>{t.title}</Button>
            )) : <p className="p-2 text-sm text-muted-foreground">لا توجد محادثات بعد</p>}
          </Card>
          {threadId ? <Thread threadId={threadId} /> : <EmptyState title="ابدأ محادثة جديدة" hint="اكتب ما تريد تعليمه للمساعد عن متجرك." />}
        </div>
      )}
    </div>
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
    finally { setBusy(false); await qc.invalidateQueries({ queryKey: ["knowledge-messages"] }); await qc.invalidateQueries({ queryKey: ["knowledge-threads"] }); }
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
