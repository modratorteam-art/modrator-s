import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Bot, ChevronDown, Code2, FileJson, Lightbulb, LogIn, RefreshCw, LogOut, Sparkles } from "lucide-react";
import { useScope } from "@/lib/scope";
import { REPLY_STAGES, replyArchitectureQuery, useSaveReplyPrompt, type ReplyStage } from "@/lib/reply-process";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, PageHeader } from "@/components/app/states";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ReplyEngineToggle } from '@/components/app/reply-engine-toggle';

export const Route = createFileRoute("/_authenticated/app/reply-process")({
  head: () => ({
    meta: [
      { title: "معمارية الرد على العملاء — Modrator" },
      { name: "description", content: "مراحل الرد على العملاء السبع: الفلسفة والمدخلات والمخرجات وتعليمات الذكاء الاصطناعي" },
      { property: "og:title", content: "معمارية الرد على العملاء — Modrator" },
      { property: "og:description", content: "مراحل الرد على العملاء السبع وتعليمات كل مرحلة" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ReplyProcessPage,
});

function Fold({ title, icon, badge, big, children }: { title: string; icon: ReactNode; badge?: ReactNode; big?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <section className={cn(big ? "rounded-2xl border border-border bg-card shadow-soft" : "rounded-xl border border-border/70 bg-form-canvas/40")}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)}
        className={cn("flex w-full items-center gap-3 text-start", big ? "p-4" : "px-3 py-3")}>
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">{icon}</span>
        <span className={cn("min-w-0 flex-1 font-bold", big ? "text-base" : "text-sm")}>{title}</span>
        {badge}
        <ChevronDown className={cn("size-4 shrink-0 text-muted-foreground motion-safe:transition-transform", open && "rotate-180")} />
      </button>
      {open && <div className={cn(big ? "space-y-2 px-4 pb-4" : "px-3 pb-3")}>{children}</div>}
    </section>
  );
}

const List = ({ items }: { items: string[] }) => (
  <ul className="list-disc space-y-1 ps-5 text-sm leading-relaxed">{items.map((x) => <li key={x}>{x}</li>)}</ul>
);

function ReplyProcessPage() {
  const s = useScope();
  const q = replyArchitectureQuery(s);
  const qc = useQueryClient();
  const { data, isLoading, error, refetch, isFetching } = useQuery(q);
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: q.queryKey });
    const r = await refetch();
    if (r.error) toast.error(r.error.message); else toast.success("تم تحديث المعمارية من النظام");
  };
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  return (
    <div dir="rtl" className="space-y-3">
      <PageHeader title="معمارية الرد على العملاء" subtitle={`المراحل السبع التي تمر بها كل رسالة حتى يصل الرد للعميل — إصدار ${data?.version ?? ""}`}
        action={<Button variant="outline" size="sm" onClick={refresh} disabled={isFetching}>
          <RefreshCw className={cn("size-4", isFetching && "animate-spin")} />تحديث</Button>} />
      <ReplyEngineToggle engine="legacy" />
      {(data?.stages ?? REPLY_STAGES).map((st) => {
        const row = data?.prompts.find((r) => r.stage === st.n);
        return <StageCard key={st.n} st={st} saved={row?.prompt ?? ""} updatedAt={row?.updated_at} />;
      })}
    </div>
  );
}

function StageCard({ st, saved, updatedAt }: { st: ReplyStage; saved: string; updatedAt?: string | undefined }) {
  const badge = (
    <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium",
      st.ai ? "border-primary/40 text-primary" : "border-border text-muted-foreground")}>
      {st.ai ? <><Sparkles className="size-3" />ذكاء اصطناعي</> : <><Code2 className="size-3" />كود برمجي</>}
    </span>
  );
  return (
    <Fold big title={`المرحلة ${st.n}: ${st.title}`} icon={<span className="text-sm font-bold">{st.n}</span>} badge={badge}>
      <Fold title="فلسفة المرحلة" icon={<Lightbulb className="size-4" />}><p className="text-sm leading-relaxed">{st.philosophy}</p></Fold>
      <Fold title="مدخلات المرحلة" icon={<LogIn className="size-4" />}><List items={st.inputs} /></Fold>
      <Fold title="مخرجات المرحلة" icon={<LogOut className="size-4" />}><List items={st.outputs} /></Fold>
      <Fold title="صيغة المخرجات" icon={<FileJson className="size-4" />}>
        <pre dir="auto" className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed">{st.format}</pre>
      </Fold>
      {st.ai && <Fold title="System Prompt" icon={<Bot className="size-4" />}><PromptBox st={st} saved={saved} updatedAt={updatedAt} /></Fold>}
    </Fold>
  );
}

function PromptBox({ st, saved, updatedAt }: { st: ReplyStage; saved: string; updatedAt?: string | undefined }) {
  const s = useScope();
  const save = useSaveReplyPrompt(s);
  const initial = saved || st.defaultPrompt || "";
  const [v, setV] = useState(initial);
  useEffect(() => setV(initial), [initial]);
  const canEdit = s.role === "owner" || s.role === "admin";
  return (
    <div className="form-canvas space-y-2">
      <Textarea aria-label={`System Prompt المرحلة ${st.n}`} rows={14} dir="auto" value={v} disabled={!canEdit} onChange={(e) => setV(e.target.value)} />
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={!canEdit || save.isPending || v === initial || !v.trim()}
          onClick={() => save.mutate({ stage: st.n, prompt: v }, { onSuccess: () => toast.success("اتحفظ الـ System Prompt"), onError: (e) => toast.error(e.message) })}>
          حفظ
        </Button>
        <span className="text-xs text-muted-foreground">{updatedAt && saved ? `آخر حفظ: ${fmtDate(updatedAt)}` : "يعمل حاليًا بالتعليمات الافتراضية"}</span>
      </div>
    </div>
  );
}
