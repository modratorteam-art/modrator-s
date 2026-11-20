import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { egp, useAdjustBalance, useAdminAccounts, useSetTrial } from "@/lib/billing";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/admin/accounts")({
  head: () => ({ meta: [{ title: "الحسابات — إدارة Modrator" }, { name: "description", content: "أرصدة الحسابات ورصيد التجربة والاستهلاك والدعم" }, { property: "og:title", content: "الحسابات — إدارة Modrator" }, { property: "og:description", content: "أرصدة الحسابات ورصيد التجربة والاستهلاك والدعم" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Accounts,
});

const nf = new Intl.NumberFormat("en-US");

function Actions({ ws, trial }: { ws: string; trial: number }) {
  const adj = useAdjustBalance();
  const setTrial = useSetTrial();
  const [amt, setAmt] = useState(""); const [note, setNote] = useState(""); const [t, setT] = useState(String(trial));
  const go = (kind: "credit" | "debit") => adj.mutate({ workspaceId: ws, kind, amount: Number(amt), note, key: crypto.randomUUID() },
    { onSuccess: () => { toast.success("تم تسجيل التسوية"); setAmt(""); setNote(""); }, onError: (e) => toast.error(e.message) });
  return (
    <details className="text-sm"><summary className="cursor-pointer text-link">إجراءات إدارية</summary>
      <div className="mt-2 space-y-2">
        <div className="flex flex-wrap gap-2">
          <Input className="w-28" type="number" dir="ltr" placeholder="المبلغ" value={amt} onChange={(e) => setAmt(e.target.value)} />
          <Input className="flex-1" placeholder="سبب التسوية (إلزامي)" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button size="sm" disabled={adj.isPending || !(Number(amt) > 0) || note.trim().length < 3} onClick={() => go("credit")}>إضافة</Button>
          <Button size="sm" variant="outline" disabled={adj.isPending || !(Number(amt) > 0) || note.trim().length < 3} onClick={() => go("debit")}>خصم</Button>
        </div>
        <div className="flex gap-2">
          <Input className="w-40" type="number" dir="ltr" value={t} onChange={(e) => setT(e.target.value)} />
          <Button size="sm" variant="outline" disabled={setTrial.isPending} onClick={() => setTrial.mutate({ workspaceId: ws, tokens: Math.max(0, Math.round(Number(t))) }, { onSuccess: () => toast.success("تم تحديث رصيد التجربة"), onError: (e) => toast.error(e.message) })}>ضبط رصيد التجربة (توكن)</Button>
        </div>
      </div>
    </details>
  );
}

function Accounts() {
  const [search, setSearch] = useState("");
  const q = useAdminAccounts(search);
  return (
    <div className="space-y-3">
      <PageHeader title="الحسابات" />
      <Input placeholder="بحث بالاسم أو البريد أو اسم المساحة" value={search} onChange={(e) => setSearch(e.target.value)} />
      {q.isLoading ? <LoadingState /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? <EmptyState title="لا توجد حسابات" /> : q.data.map((r) => (
        <Card key={r.workspaceId} className="space-y-2 p-3 shadow-sm">
          <p className="font-semibold">{r.workspace} <span className="text-xs font-normal text-muted-foreground">· {r.ownerName ?? "—"} · <span dir="ltr">{r.email ?? "—"}</span></span></p>
          <div className="grid grid-cols-2 gap-1 text-xs md:grid-cols-4">
            <span>المدفوع: {egp(r.balance)}</span><span>المتاح: {egp(r.available)}</span><span>المحجوز: {egp(r.held)}</span>
            <span>التجربة: {nf.format(r.trialTokens)} توكن</span><span>استهلاك AI: {egp(r.charged)}</span><span>دعم Rady Ads: {egp(r.support)} ({r.supportPercent}%)</span>
          </div>
          <Actions ws={r.workspaceId} trial={r.trialTokens} />
        </Card>
      ))}
    </div>
  );
}
