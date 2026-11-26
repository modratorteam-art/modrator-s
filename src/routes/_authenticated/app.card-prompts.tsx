import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { CARD_PROMPT_STAGES, cardPromptsQuery, useSaveCardPrompt } from "@/lib/card-prompts";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, PageHeader } from "@/components/app/states";
import { fmtDate } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/app/card-prompts")({
  head: () => ({
    meta: [
      { title: "تعليمات معالجة بطاقة التوجيه — Modrator" },
      { name: "description", content: "الصق تعليمات النظام لكل مرحلة ذكاء اصطناعي في معالجة بطاقة التوجيه" },
      { property: "og:title", content: "تعليمات معالجة بطاقة التوجيه — Modrator" },
      { property: "og:description", content: "الصق تعليمات النظام لكل مرحلة ذكاء اصطناعي في معالجة بطاقة التوجيه" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CardPromptsPage,
});

function CardPromptsPage() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(cardPromptsQuery(s));
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  return (
    <div dir="rtl" className="space-y-3">
      <PageHeader title="تعليمات معالجة بطاقة التوجيه" subtitle="الصق تعليمات كل مرحلة زي ما هي، وهتتحفظ وتتستخدم بالحرف" />
      {CARD_PROMPT_STAGES.map((st) => {
        const row = data?.find((r) => r.stage === st.stage);
        return <StageBox key={st.stage} stage={st.stage} label={st.label} initial={row?.prompt ?? ""} updatedAt={row?.updated_at} />;
      })}
    </div>
  );
}

function StageBox({ stage, label, initial, updatedAt }: { stage: number; label: string; initial: string; updatedAt?: string | undefined }) {
  const s = useScope();
  const save = useSaveCardPrompt(s);
  const [v, setV] = useState(initial);
  useEffect(() => setV(initial), [initial]);
  const canEdit = s.role === "owner" || s.role === "admin";
  return (
    <Card className="space-y-2 p-4">
      <p className="font-semibold">{label}</p>
      <Textarea aria-label={label} rows={10} dir="auto" value={v} disabled={!canEdit} onChange={(e) => setV(e.target.value)} placeholder="الصق التعليمات هنا" />
      <div className="flex items-center gap-3">
        <Button disabled={!canEdit || save.isPending || v === initial}
          onClick={() => save.mutate({ stage, prompt: v }, { onSuccess: () => toast.success("اتحفظت التعليمات"), onError: (e) => toast.error(e.message) })}>
          حفظ
        </Button>
        <span className="text-xs text-muted-foreground">{updatedAt ? `آخر حفظ: ${fmtDate(updatedAt)}` : initial ? "" : "لسه متحطتش"}</span>
      </div>
    </Card>
  );
}
