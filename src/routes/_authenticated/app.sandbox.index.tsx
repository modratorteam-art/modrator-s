import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { testConversationsQuery, useCreateTestConversation } from "@/lib/sandbox";
import { CHANNEL, fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingState, ErrorState, EmptyState, PageHeader, NotActiveNote } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/sandbox/")({
  head: () => ({
    meta: [
      { title: "المحادثات التجريبية — Modrator" },
      { name: "description", content: "جرّب ردود Modrator في محادثات تحاكي Messenger وWhatsApp" },
      { property: "og:title", content: "المحادثات التجريبية — Modrator" },
      { property: "og:description", content: "جرّب ردود Modrator في محادثات تحاكي Messenger وWhatsApp" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Sandbox,
});

function Sandbox() {
  const s = useScope();
  const navigate = useNavigate();
  const { data, isLoading, error, refetch } = useQuery(testConversationsQuery(s));
  const create = useCreateTestConversation(s);
  const [channel, setChannel] = useState<"messenger" | "whatsapp">("messenger");

  const start = () =>
    create.mutate({ system: s.system, channel }, {
      onSuccess: ({ id }) => navigate({ to: "/app/sandbox/$id", params: { id } }),
      onError: (e) => toast.error(`تعذر إنشاء المحادثة: ${e.message}`),
    });

  const pill = (on: boolean) => `rounded-lg border px-3 py-2 text-sm ${on ? "border-brand bg-brand/10 font-semibold text-brand" : "text-muted-foreground"}`;

  return (
    <>
      <PageHeader title="المحادثات التجريبية" />
      <NotActiveNote>هذه محادثات محاكاة: تمر عبر المحركات الحقيقية، لكن لا تُرسل أي رسالة إلى Messenger أو WhatsApp، ولا تظهر ضمن المحادثات أو الإحصاءات الحقيقية.</NotActiveNote>
      <Card className="my-4 space-y-3 p-4 shadow-sm">
        <h2 className="font-semibold">محادثة تجريبية جديدة</h2>
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">القناة المحاكية</p>
          <div className="flex gap-2">{(["messenger", "whatsapp"] as const).map((c) => <button key={c} className={pill(channel === c)} onClick={() => setChannel(c)}>{CHANNEL[c]}</button>)}</div>
        </div>
        <Button onClick={start} disabled={create.isPending}>{create.isPending ? "جارٍ الإنشاء…" : "بدء المحادثة"}</Button>
      </Card>
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : (data ?? []).length === 0 ? (
        <EmptyState title="لا توجد محادثات تجريبية في هذا النظام" />
      ) : (
        <div className="space-y-2">
          {(data ?? []).map((c) => (
            <Link key={c.id} to="/app/sandbox/$id" params={{ id: c.id }}>
              <Card className="flex items-center justify-between gap-3 p-4 shadow-sm hover:bg-muted/50">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{c.subject}</p>
                  <p className="text-xs text-muted-foreground">{fmtDate(c.last_message_at ?? c.created_at)}</p>
                </div>
                <Badge variant="outline">محاكاة {CHANNEL[c.channel]}</Badge>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
