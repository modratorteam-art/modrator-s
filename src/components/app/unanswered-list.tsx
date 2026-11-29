import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { unansweredQuery, useResolveUnanswered } from "@/lib/operations";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { LoadingState, ErrorState, EmptyState } from "@/components/app/states";

/** Questions the system stopped answering; shared by the home card page and the guidance page. */
export function UnansweredList({ onAddGuidance }: { onAddGuidance?: (question: string) => void }) {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(unansweredQuery(s));
  const resolve = useResolveUnanswered(s);
  const canEdit = s.role === "owner" || s.role === "admin";
  if (isLoading) return <LoadingState />;
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (!data?.length) return <EmptyState title="لا توجد أسئلة بدون رد" hint="كل أسئلة العملاء تم الرد عليها." />;
  return (
    <div className="space-y-2">
      {data.map((d) => {
        const customer = d.conversations?.customers?.name ?? "عميل غير معروف";
        const body = d.messages?.body?.trim();
        const question = body || "رسالة بدون نص (صورة أو مرفق أو رسالة فارغة)";
        const isTest = !!d.conversations?.is_test;
        return (
          <Card key={d.id} className="space-y-2 p-4 shadow-sm">
            <p className="font-semibold">{customer}{isTest && <span className="ms-2 text-xs text-muted-foreground">(تجربة)</span>}</p>
            <p className={`text-sm ${body ? "" : "italic text-muted-foreground"}`}>{question}</p>
            {d.hold_reason && <p className="whitespace-pre-wrap break-words rounded-md border border-brand/40 bg-brand/10 p-2 text-sm">تعذر إكمال الرد: {d.hold_reason}</p>}
            <p className="text-xs text-muted-foreground">{fmtDate(d.created_at)}</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button size="sm" variant="secondary" asChild><Link to="/app/conversations/$id" params={{ id: d.conversation_id }}>فتح المحادثة</Link></Button>
              <Button size="sm" variant="outline" disabled={resolve.isPending}
                onClick={() => resolve.mutate(d.id, { onSuccess: () => toast.success("تم الحل — اختفت الحالة من القائمة"), onError: (e) => toast.error(e.message) })}>
                تم الحل
              </Button>
              {canEdit && (onAddGuidance
                ? <Button size="sm" onClick={() => onAddGuidance(body ?? "")}>إنشاء بطاقة توجيه</Button>
                : <Button size="sm" asChild><Link to="/app/guidance2">إنشاء بطاقة توجيه</Link></Button>)}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
