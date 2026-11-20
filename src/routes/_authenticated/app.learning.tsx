import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { learningQuery, knowledgeConflictsQuery, useResolveKnowledgeConflict, useApproveCandidate, useRejectCandidate, itemVariantsQuery, closeCandidate, matchField, type Candidate } from "@/lib/learning";
import { LEARN_SECTIONS, LEARN_KIND_LABELS, type ConflictChoice, type LearnSection } from "@/core/learning";
import { catalogListQuery } from "@/lib/catalog";
import { dataFieldsQuery } from "@/lib/fields";
import { guidanceQuery } from "@/lib/guidance";
import { CandidateCard } from "@/components/app/learning-cards";
import { CardEditor, emptyCard } from "@/components/app/guidance-card-editor";
import { TitleCombobox } from "@/components/app/title-combobox";
import { MultiSelect } from "@/components/app/multi-select";
import { useCustomFields } from "@/components/app/dynamic-fields";
import { Field } from "@/components/app/states";
import { fmtDate } from "@/lib/format";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, PageHeader } from "@/components/app/states";
import { useQueryClient } from "@tanstack/react-query";

export const Route = createFileRoute("/_authenticated/app/learning")({
  head: () => ({
    meta: [
      { title: "التعلم اليدوي — Modrator" },
      { name: "description", content: "راجع واعتمد المعلومات الجديدة التي ظهرت في المحادثات" },
      { property: "og:title", content: "التعلم اليدوي — Modrator" },
      { property: "og:description", content: "راجع واعتمد المعلومات الجديدة التي ظهرت في المحادثات" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Learning,
});

const sel = "h-9 rounded-md border bg-background px-2 text-sm";

function Learning() {
  const s = useScope();
  const q = useQuery(learningQuery(s));
  const [guidanceFor, setGuidanceFor] = useState<Candidate | null>(null);
  const guidance = useQuery(guidanceQuery(s));
  const items = useQuery(catalogListQuery(s));
  const qc = useQueryClient();
  return (
    <div dir="rtl">
      <PageHeader title="التعلم اليدوي" subtitle="معلومات مرشحة من المحادثات التي لم يجد لها النظام إجابة — لا يُعتمد شيء دون موافقتك" />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <Accordion type="multiple" className="space-y-2">
          <ConflictSection />
          {LEARN_SECTIONS.map((sec) => {
            const list = (q.data ?? []).filter((c) => c.section === sec.id);
            return (
              <AccordionItem key={sec.id} value={sec.id} className="rounded-lg border bg-card px-4">
                <AccordionTrigger className="hover:no-underline"><span className="flex items-center gap-2">{sec.label}<Badge variant="secondary">{list.length}</Badge></span></AccordionTrigger>
                <AccordionContent className="space-y-3">
                  {!list.length && <p className="text-sm text-muted-foreground">لا توجد معلومات مرشحة في هذا القسم.</p>}
                  {list.map((c) => <CandidateCard key={c.id} c={c} onGuidance={() => setGuidanceFor(c)} />)}
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>
      )}
      {guidanceFor && guidance.data && (
        <CardEditor draft={{ ...emptyCard, title: guidanceFor.question.slice(0, 80) }} situations={guidance.data.situations}
          items={(items.data ?? []).map((i) => ({ id: i.id, name: i.name }))} cards={guidance.data.cards}
          onClose={() => setGuidanceFor(null)}
          onSaved={async () => { await closeCandidate(s, guidanceFor.id).catch(() => {}); qc.invalidateQueries({ queryKey: ["learning"] }); setGuidanceFor(null); }}
          context={<div className="rounded-lg border bg-muted/40 p-3 text-sm"><p className="font-semibold">{guidanceFor.customerName ?? "عميل"}</p><p className="text-muted-foreground">{guidanceFor.question}</p>{guidanceFor.rawMessage !== guidanceFor.question && <p className="text-xs text-muted-foreground">«{guidanceFor.rawMessage}»</p>}</div>} />
      )}
    </div>
  );
}


function ConflictSection() {
  const s = useScope();
  const q = useQuery(knowledgeConflictsQuery(s));
  const resolve = useResolveKnowledgeConflict();
  const canEdit = s.role === "owner" || s.role === "admin";
  const list = q.data ?? [];
  const act = (c: (typeof list)[number], choice: "a" | "b" | "merge") =>
    resolve.mutate({ c, choice }, { onSuccess: () => toast.success("تم فك التعارض — الرد الآخر أُوقف ولم يُحذف"), onError: (e) => toast.error(e.message) });
  return (
    <AccordionItem value="conflicts" className="rounded-lg border bg-card px-4">
      <AccordionTrigger className="hover:no-underline"><span className="flex items-center gap-2">فك التعارض<Badge variant={list.length ? "destructive" : "secondary"}>{list.length}</Badge></span></AccordionTrigger>
      <AccordionContent className="space-y-3">
        {!list.length && <p className="text-sm text-muted-foreground">لا توجد ردود معتمدة متعارضة.</p>}
        {list.map((c) => (
          <Card key={c.a.id + c.b.id} className="space-y-2 p-4 text-sm shadow-sm">
            <p className="text-muted-foreground">هذا الرد كان معتمدًا مسبقًا، لكن لاحظنا تعارضًا بينه وبين رد آخر في النظام ({c.reason}).</p>
            <div className="rounded-md bg-muted/50 p-2"><p className="font-semibold">{c.a.title}</p><p>{c.a.body}</p></div>
            <div className="rounded-md bg-muted/50 p-2"><p className="font-semibold">{c.b.title}</p><p>{c.b.body}</p></div>
            {canEdit && <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={resolve.isPending} onClick={() => act(c, "a")}>اعتماد الأول</Button>
              <Button size="sm" variant="secondary" disabled={resolve.isPending} onClick={() => act(c, "b")}>اعتماد الثاني</Button>
              <Button size="sm" variant="outline" disabled={resolve.isPending} onClick={() => act(c, "merge")}>دمج الاثنين</Button>
            </div>}
          </Card>
        ))}
      </AccordionContent>
    </AccordionItem>
  );
}
