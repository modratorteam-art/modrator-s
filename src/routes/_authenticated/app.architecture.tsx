import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Bot, Check, Code2, Copy, Search, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { architectureMirrorQuery } from "@/lib/architecture-mirror";
import { accountQuery } from "@/lib/account";
import { useScope } from "@/lib/scope";
import { ARCHITECTURE_GROUPS, ARCHITECTURE_NODES, type ArchitectureNode, type ArchitectureNodeKind } from "@/core/defined-cards/architecture-mirror";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ErrorState, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/architecture")({
  head: () => ({
    meta: [
      { title: "معمارية الرد الآلي — Modrator" },
      { name: "description", content: "مرآة حية لكل خطوة في نظام بطاقات الرد الـ 10." },
      { property: "og:title", content: "معمارية الرد الآلي — Modrator" },
      { property: "og:description", content: "مرآة حية لكل خطوة في نظام بطاقات الرد الـ 10." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery);
    if (account.activeWorkspace) await context.queryClient.ensureQueryData(architectureMirrorQuery({ workspaceId: account.activeWorkspace.id, userId: account.userId, system: account.activeSystem, role: account.activeWorkspace.role }));
  },
  pendingComponent: () => <LoadingState rows={4} />,
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  component: ArchitecturePage,
});

type Filter = "all" | ArchitectureNodeKind | "assistant";

function ArchitecturePage() {
  const scope = useScope();
  const { data } = useSuspenseQuery(architectureMirrorQuery(scope));
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const nodes = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("ar");
    return ARCHITECTURE_NODES.filter((node) => {
      const groupMatch = filter === "all" || node.kind === filter || node.group === filter;
      const textMatch = !term || `${node.id} ${node.nameAr} ${node.summaryAr}`.toLocaleLowerCase("ar").includes(term);
      return groupMatch && textMatch;
    });
  }, [filter, search]);
  const aiCount = ARCHITECTURE_NODES.filter((node) => node.kind === "ai").length;
  const codeCount = ARCHITECTURE_NODES.length - aiCount;
  const activeCards = data.cards.filter((card) => card.isActive).length;

  return (
    <div dir="rtl" className="min-w-0 max-w-full space-y-5 overflow-hidden break-words [overflow-wrap:anywhere]">
      <PageHeader title="معمارية الرد الآلي" subtitle="مرآة حية لكل خطوة في نظام بطاقات الرد الـ 10 — تتحدث تلقائياً مع أي تعديل في النظام أو بيانات متجرك." />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="إجمالي العقد" value={ARCHITECTURE_NODES.length.toLocaleString("ar-EG")} />
        <Stat label="ذكاء اصطناعي / برمجية" value={`${aiCount} / ${codeCount}`} />
        <Stat label="حالة الرد الآلي" value={data.autoReplyEnabled ? "مفعّل" : "متوقف"} tone={data.autoReplyEnabled ? "ok" : "muted"} />
        <Stat label="البطاقات المفعّلة" value={`${activeCards} / 10`} />
      </div>

      <Card className="space-y-3 p-3 sm:p-4">
        <div className="flex min-w-0 items-center gap-2">
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث بالاسم أو المعرّف أو الوصف" className="min-w-0" aria-label="بحث في المعمارية" />
        </div>
        <div className="flex min-w-0 flex-wrap gap-2">
          <FilterButton active={filter === "all"} onClick={() => setFilter("all")}>الكل</FilterButton>
          <FilterButton active={filter === "ai"} onClick={() => setFilter("ai")}><Bot className="size-3.5" /> ذكاء اصطناعي</FilterButton>
          <FilterButton active={filter === "code"} onClick={() => setFilter("code")}><Code2 className="size-3.5" /> برمجية</FilterButton>
          <FilterButton active={filter === "assistant"} onClick={() => setFilter("assistant")}><Sparkles className="size-3.5" /> مساعد التاجر</FilterButton>
        </div>
      </Card>

      <div className="space-y-4">
        {ARCHITECTURE_GROUPS.map((group) => {
          const groupNodes = nodes.filter((node) => node.group === group.id);
          if (!groupNodes.length) return null;
          return (
            <section key={group.id} aria-labelledby={`architecture-${group.id}`} className="space-y-2">
              <div className="flex min-w-0 items-end justify-between gap-2">
                <div className="min-w-0">
                  <h2 id={`architecture-${group.id}`} className="text-base font-bold">{group.titleAr}</h2>
                  <p className="text-xs text-muted-foreground">{group.descriptionAr}</p>
                </div>
                <Badge variant="outline" className="shrink-0">{groupNodes.length} عقد</Badge>
              </div>
              <div className="space-y-2">
                {groupNodes.map((node) => <NodeCard key={node.id} node={node} prompts={data.livePrompts} />)}
              </div>
            </section>
          );
        })}
        {!nodes.length && <Card className="p-6 text-center text-sm text-muted-foreground">لا توجد عقد تطابق البحث الحالي.</Card>}
      </div>

      <Card className="space-y-3 p-4">
        <div className="flex min-w-0 items-center gap-2"><Sparkles className="size-4 shrink-0 text-primary" /><h2 className="min-w-0 text-base font-bold">البطاقات الـ 10 المرتبطة حالياً بمتجرك</h2></div>
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">
          {data.cards.map((card) => <div key={card.cardId} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 p-3 text-sm"><span className="min-w-0">{card.nameAr}</span><div className="flex shrink-0 flex-wrap justify-end gap-1"><Badge variant={card.isActive ? "default" : "secondary"}>{card.isActive ? "مفعّلة" : "معطّلة"}</Badge><Badge variant="outline">{card.hasContent ? "بها محتوى" : "فارغة"}</Badge></div></div>)}
        </div>
      </Card>
    </div>
  );
}

function Stat({ label, value, tone = "default" }: { label: string; value: string; tone?: "default" | "ok" | "muted" }) {
  return <Card className="min-w-0 space-y-1 p-3"><p className="truncate text-[11px] text-muted-foreground">{label}</p><p className={`truncate text-lg font-bold ${tone === "ok" ? "text-primary" : tone === "muted" ? "text-muted-foreground" : "text-foreground"}`}>{value}</p></Card>;
}

function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return <Button type="button" size="sm" variant={active ? "default" : "outline"} onClick={onClick} className="max-w-full gap-1.5">{children}</Button>;
}

function NodeCard({ node, prompts }: { node: ArchitectureNode; prompts: { classifier: string; planner: string; decision: string; drafterInstructions: string; drafterPromptTemplate: string; assistant: string; factsGuard: string; draftRules: string } }) {
  const [open, setOpen] = useState(false);
  const prompt = node.promptSource === "classifier" ? prompts.classifier : node.promptSource === "planner" ? prompts.planner : node.promptSource === "decision" ? prompts.decision : node.promptSource === "drafter" ? `${prompts.drafterInstructions}\n\n${prompts.drafterPromptTemplate}` : node.promptSource === "assistant" ? prompts.assistant : null;
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
      <CollapsibleTrigger asChild>
        <button type="button" className="flex min-w-0 w-full items-center gap-2 p-3 text-right hover:bg-muted/50">
          <span className="w-10 shrink-0 font-mono text-xs font-bold text-primary">{node.id}</span><span className="min-w-0 flex-1 truncate text-sm font-semibold">{node.nameAr}</span><Badge variant={node.kind === "ai" ? "default" : "secondary"} className="shrink-0">{node.kind === "ai" ? "ذكاء اصطناعي" : "برمجية"}</Badge><span className="shrink-0 text-xs text-muted-foreground">{open ? "−" : "+"}</span>
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="min-w-0 space-y-3 border-t border-border p-3 text-sm">
        <p className="leading-6">{node.summaryAr}</p>
        <DetailList title="المدخلات" items={node.inputsAr} />
        <DetailList title="المخرجات" items={node.outputsAr} />
        {node.fallbackAr && <div className="rounded-lg bg-muted/50 p-3"><p className="mb-1 text-xs font-semibold text-muted-foreground">عند الفشل أو التوقف</p><p className="leading-6">{node.fallbackAr}</p></div>}
        <p className="break-words text-[11px] text-muted-foreground">مرجع داخلي: {node.sourceRef}</p>
        {prompt && <PromptBox prompt={prompt} />}
      </CollapsibleContent>
    </Collapsible>
  );
}

function DetailList({ title, items }: { title: string; items: string[] }) {
  return <div><p className="mb-1 text-xs font-semibold text-muted-foreground">{title}</p><ul className="list-disc space-y-1 pr-5 leading-6">{items.map((item) => <li key={item}>{item}</li>)}</ul></div>;
}

function PromptBox({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(prompt); setCopied(true); toast.success("تم نسخ البرومبت الحي"); setTimeout(() => setCopied(false), 1500); }
    catch { toast.error("تعذر النسخ من المتصفح"); }
  };
  return <div className="min-w-0 space-y-2 rounded-lg border border-primary/20 bg-muted/30 p-3"><div className="flex min-w-0 items-center justify-between gap-2"><p className="text-xs font-semibold text-primary">البرومبت الحي</p><Button type="button" size="sm" variant="outline" onClick={copy} className="shrink-0 gap-1.5">{copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} نسخ</Button></div><pre className="max-h-80 min-w-0 overflow-x-auto whitespace-pre-wrap break-words text-xs leading-6 text-foreground">{prompt}</pre></div>;
}
