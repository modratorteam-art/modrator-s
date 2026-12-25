import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { canRetry, inboundOutcome, outboxAlertSummary, outboxHealth } from "@/core/integrations/dafter/audit";
import { getDafterInboundAuditLogs, getDafterOutboxMonitoring, retryAllDafterOutboxEvents, retryQuarantinedOutboxEvent } from "@/lib/dafter-audit.functions";

const HEALTH: Record<string, { label: string; variant: "secondary" | "outline" | "destructive" | "default" }> = {
  sent: { label: "أُرسل", variant: "default" },
  pending: { label: "في الانتظار", variant: "secondary" },
  processing: { label: "قيد الإرسال", variant: "secondary" },
  retrying: { label: "فشل — سيُعاد تلقائيًا", variant: "outline" },
  quarantined: { label: "معزول — يحتاج مراجعة", variant: "destructive" },
};
const OUTCOME: Record<string, string> = { applied: "مسجل ومطبق", stale: "مستبعد (حدث قديم)", rejected: "مرفوض", recorded: "مسجل" };
const when = (v: string | null) => (v ? new Date(v).toLocaleString("ar-EG") : "—");

export function DafterIntegrationAudit({ workspaceId }: { workspaceId: string }) {
  const qc = useQueryClient();
  const getOut = useServerFn(getDafterOutboxMonitoring);
  const getIn = useServerFn(getDafterInboundAuditLogs);
  const retry = useServerFn(retryQuarantinedOutboxEvent);
  const retryAll = useServerFn(retryAllDafterOutboxEvents);
  const out = useQuery({ queryKey: ["dafter-outbox", workspaceId], queryFn: () => getOut({ data: { workspaceId } }) });
  const inb = useQuery({ queryKey: ["dafter-inbound", workspaceId], queryFn: () => getIn({ data: { workspaceId } }) });
  const summary = outboxAlertSummary(out.data ?? []);
  const m = useMutation({
    mutationFn: (eventId: string) => retry({ data: { workspaceId, eventId } }),
    onSuccess: () => { toast.success("أُعيد الحدث إلى طابور الإرسال"); void qc.invalidateQueries({ queryKey: ["dafter-outbox", workspaceId] }); },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذرت إعادة الإرسال"),
  });
  const retryAllMutation = useMutation({
    mutationFn: () => retryAll({ data: { workspaceId } }),
    onSuccess: async (res) => {
      toast.success(`تم إرسال ${res.sent} · متبقٍ/فشل ${res.failed}`);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["dafter-outbox", workspaceId] }),
        qc.invalidateQueries({ queryKey: ["dafter-inbound", workspaceId] }),
      ]);
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "تعذرت إعادة الإرسال"),
  });

  return (
    <Card className="space-y-3 border-border bg-background p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-foreground">مراقبة تكامل دافتر</h2>
        <Button size="sm" variant="outline" onClick={() => { void out.refetch(); void inb.refetch(); }}>
          <RefreshCw className="size-4" /> تحديث
        </Button>
      </div>
      {summary.showAlert && (
        <div role="alert" className="flex flex-col gap-3 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p>توجد أحداث تحتاج متابعة: فاشلة {summary.failedCount} · معزولة {summary.deadLetterCount} · متأخرة {summary.stalePendingCount} · عالقة {summary.stuckProcessingCount}.</p>
          <Button size="sm" variant="destructive" disabled={retryAllMutation.isPending} onClick={() => retryAllMutation.mutate()}>
            {retryAllMutation.isPending ? "جارٍ إعادة الإرسال…" : "إعادة إرسال المعلّق الآن"}
          </Button>
        </div>
      )}
      <Tabs defaultValue="out">
        <TabsList>
          <TabsTrigger value="out">أحداث الصادر</TabsTrigger>
          <TabsTrigger value="in">سجل الوارد</TabsTrigger>
        </TabsList>
        <TabsContent value="out" className="space-y-2">
          {out.isLoading ? <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>
            : out.error ? <p className="text-sm text-destructive">{out.error.message}</p>
            : (out.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">لا توجد أحداث صادرة</p>
            : out.data!.map((e) => {
              const h = HEALTH[outboxHealth(e)]!;
              return (
                <div key={e.id} className="space-y-1 rounded-lg border border-border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium" dir="ltr">{e.event_type}</span>
                    <Badge variant={h.variant}>{h.label}</Badge>
                  </div>
                  <p className="text-muted-foreground">المحاولات: {e.attempts} · أُنشئ: {when(e.created_at)} · {e.sent_at ? `أُرسل: ${when(e.sent_at)}` : `المحاولة التالية: ${when(e.next_attempt_at)}`}</p>
                  {e.last_error && <p className="text-destructive" dir="auto">{e.last_error}</p>}
                  {canRetry(e) && (
                    <Button size="sm" disabled={m.isPending} onClick={() => m.mutate(e.id)}>إعادة الإرسال</Button>
                  )}
                </div>
              );
            })}
        </TabsContent>
        <TabsContent value="in" className="space-y-2">
          {inb.isLoading ? <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>
            : inb.error ? <p className="text-sm text-destructive">{inb.error.message}</p>
            : (inb.data ?? []).length === 0 ? <p className="text-sm text-muted-foreground">لم تصل أي حمولات من دافتر بعد</p>
            : inb.data!.map((e) => (
              <div key={e.id} className="space-y-1 rounded-lg border border-border p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium" dir="ltr">{e.event_type}</span>
                  <Badge variant="secondary">{OUTCOME[inboundOutcome(e.status)]}</Badge>
                </div>
                <p className="text-muted-foreground">حالة دافتر: {e.dafter_status ?? "—"} · المبلغ المحصل: {e.collected_amount ?? "—"} · وقت الحدوث: {when(e.occurred_at)} · الاستلام: {when(e.received_at)}</p>
              </div>
            ))}
        </TabsContent>
      </Tabs>
    </Card>
  );
}
