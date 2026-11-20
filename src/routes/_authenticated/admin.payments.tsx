import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { DEPOSIT_STATUS, egp, useAdminPayments, useReceiptUrl, useReviewPayment } from "@/lib/billing";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Confirm, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/admin/payments")({
  head: () => ({ meta: [{ title: "طلبات الشحن — إدارة Modrator" }, { name: "description", content: "مراجعة واعتماد أو رفض طلبات شحن الرصيد" }, { property: "og:title", content: "طلبات الشحن — إدارة Modrator" }, { property: "og:description", content: "مراجعة واعتماد أو رفض طلبات شحن الرصيد" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Payments,
});

function Payments() {
  const [status, setStatus] = useState<"pending" | "approved" | "rejected" | "all">("pending");
  const q = useAdminPayments(status);
  const review = useReviewPayment();
  const receipt = useReceiptUrl();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  return (
    <div className="space-y-4">
      <PageHeader title="طلبات الشحن" />
      <div className="flex gap-1">
        {(["pending", "approved", "rejected", "all"] as const).map((k) => (
          <button key={k} onClick={() => setStatus(k)} className={`rounded-full border px-3 py-1 text-xs ${status === k ? "border-brand bg-brand/10 text-brand" : "text-muted-foreground"}`}>{k === "all" ? "الكل" : DEPOSIT_STATUS[k]}</button>
        ))}
      </div>
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title="لا توجد طلبات" /> : q.data.map((r) => (
        <Card key={r.id} className="space-y-2 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-semibold">{egp(Number(r.amount_egp))}</p>
            <Badge variant={r.status === "rejected" ? "destructive" : r.status === "approved" ? "default" : "secondary"}>{DEPOSIT_STATUS[r.status]}</Badge>
          </div>
          <p className="text-sm">{r.user_name ?? "—"} · <span dir="ltr">{r.email ?? "—"}</span> · {r.workspace_name}</p>
          <p className="text-xs text-muted-foreground">{fmtDate(r.created_at)} · من الرقم <span dir="ltr">{r.sender_number || "—"}</span>{r.reviewed_at ? ` · روجع ${fmtDate(r.reviewed_at)}` : ""}</p>
          {r.rejection_reason && <p className="text-xs text-destructive">سبب الرفض: {r.rejection_reason}</p>}
          <Button size="sm" variant="outline" onClick={() => receipt(r.id).then((x) => window.open(x.url, "_blank", "noopener")).catch((e) => toast.error(e.message))}>عرض الإيصال</Button>
          {r.status === "pending" && (
            <div className="flex flex-wrap gap-2">
              <Confirm trigger={<Button size="sm" disabled={review.isPending}>اعتماد وإضافة الرصيد</Button>} title="اعتماد الشحن؟" description={`سيُضاف ${egp(Number(r.amount_egp))} إلى رصيد الحساب مرة واحدة.`}
                onConfirm={() => review.mutate({ id: r.id, action: "approve" }, { onSuccess: () => toast.success("تم الاعتماد"), onError: (e) => toast.error(e.message) })} />
              <Input className="max-w-xs" placeholder="سبب الرفض" value={reasons[r.id] ?? ""} onChange={(e) => setReasons({ ...reasons, [r.id]: e.target.value })} />
              <Button size="sm" variant="destructive" disabled={review.isPending || (reasons[r.id] ?? "").trim().length < 3}
                onClick={() => review.mutate({ id: r.id, action: "reject", reason: reasons[r.id] }, { onSuccess: () => toast.success("تم الرفض"), onError: (e) => toast.error(e.message) })}>رفض</Button>
            </div>
          )}
        </Card>
      ))}
    </div>
  );
}
