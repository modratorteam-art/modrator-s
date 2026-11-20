import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { unansweredQuery, useResolveUnanswered } from "@/lib/operations";
import { guidanceQuery } from "@/lib/guidance";
import { catalogListQuery } from "@/lib/catalog";
import { CardEditor, emptyCard } from "@/components/app/guidance-card-editor";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LoadingState, ErrorState, EmptyState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/unanswered")({
  head: () => ({
    meta: [
      { title: "أسئلة ليس لها رد — Modrator" },
      { name: "description", content: "أسئلة العملاء التي توقف النظام عن الرد عليها" },
      { property: "og:title", content: "أسئلة ليس لها رد — Modrator" },
      { property: "og:description", content: "أسئلة العملاء التي توقف النظام عن الرد عليها" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Unanswered,
});

type DraftContext = { question: string; customer: string };

function Unanswered() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(unansweredQuery(s));
  const guidance = useQuery(guidanceQuery(s));
  const items = useQuery(catalogListQuery(s));
  const resolve = useResolveUnanswered(s);
  const [editor, setEditor] = useState<DraftContext | null>(null);
  const canEdit = s.role === "owner" || s.role === "admin";

  return (
    <div dir="rtl">
      <PageHeader title="أسئلة ليس لها رد" subtitle="أسئلة توقف النظام عن الرد عليها لأنه لم يعرف ماذا يقول" />
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.length ? (
        <EmptyState title="لا توجد أسئلة بدون رد" hint="كل أسئلة العملاء تم الرد عليها." />
      ) : (
        <div className="space-y-2">
          {data.map((d) => {
            const customer = d.conversations?.customers?.name ?? "عميل غير معروف";
            const body = d.messages?.body?.trim();
            const question = body || "رسالة بدون نص (صورة أو مرفق أو رسالة فارغة)";
            const isTest = !!d.conversations?.is_test;
            const open = isTest
              ? <Link to="/app/sandbox/$id" params={{ id: d.conversation_id }}>فتح المحادثة</Link>
              : <Link to="/app/conversations/$id" params={{ id: d.conversation_id }}>فتح المحادثة</Link>;
            return (
              <Card key={d.id} className="space-y-2 p-4 shadow-sm">
                <p className="font-semibold">{customer}{isTest && <span className="ms-2 text-xs text-muted-foreground">(تجربة)</span>}</p>
                <p className={`text-sm ${body ? "" : "italic text-muted-foreground"}`}>{question}</p>
                {d.hold_reason && <p className="text-xs text-muted-foreground">السبب: {d.hold_reason}</p>}
                <p className="text-xs text-muted-foreground">{fmtDate(d.created_at)}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" variant="secondary" asChild>{open}</Button>
                  <Button size="sm" variant="outline" disabled={resolve.isPending}
                    onClick={() => resolve.mutate(d.id, { onSuccess: () => toast.success("تم الحل — اختفت الحالة من القائمة"), onError: (e) => toast.error(e.message) })}>
                    تم الحل
                  </Button>
                  {canEdit && (
                    <Button size="sm" onClick={() => setEditor({ question, customer })}>إنشاء توجيه</Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {editor && guidance.data && (
        <CardEditor
          draft={{ ...emptyCard }}
          situations={guidance.data.situations}
          items={(items.data ?? []).map((i) => ({ id: i.id, name: i.name }))}
          cards={guidance.data.cards}
          onClose={() => setEditor(null)}
          context={
            <div className="rounded-lg border bg-muted/40 p-3 text-sm">
              <p className="font-semibold">{editor.customer}</p>
              <p className="text-muted-foreground">{editor.question}</p>
            </div>
          }
        />
      )}
    </div>
  );
}
