import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { DEPOSIT_STATUS, FUNDING_LABEL, OP_LABEL, egp, fileToBase64, useActivateSupport, useCreateDeposit, useReceiptUrl, useWallet } from "@/lib/billing";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ErrorState, Field, LoadingState, PageHeader } from "@/components/app/states";
import { AccordionBox } from "@/components/app/accordion-box";

export const Route = createFileRoute("/_authenticated/app/wallet")({
  head: () => ({
    meta: [
      { title: "المحفظة — Modrator" },
      { name: "description", content: "رصيد الذكاء الاصطناعي بالجنيه، الشحن، كود دعم Rady Ads وسجل الاستهلاك" },
      { property: "og:title", content: "المحفظة — Modrator" },
      { property: "og:description", content: "رصيد الذكاء الاصطناعي بالجنيه، الشحن، كود دعم Rady Ads وسجل الاستهلاك" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Wallet,
});

const nf = new Intl.NumberFormat("en-US");

function Stat({ label, value, hint }: { label: string; value: string; hint?: string | undefined }) {
  return (
    <Card className="space-y-1 p-3 shadow-sm">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-bold" dir="ltr">{value}</p>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

function Wallet() {
  const s = useScope();
  const q = useWallet(s.workspaceId);
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const d = q.data;
  const a = d.account ?? { balance: 0, held: 0, available: 0, trialTokens: 0, trialHeld: 0, trialGranted: 0, supportPercent: 0, totalDeposits: 0, totalCharged: 0, totalSupport: 0 };
  const canPay = s.role === "owner" || s.role === "admin";
  return (
    <div className="space-y-4" dir="rtl">
      <PageHeader title="المحفظة" subtitle="رصيد استخدام الذكاء الاصطناعي بالجنيه المصري" />
      {!d.settings.pricing_enabled && <p className="rounded-lg border bg-muted/50 p-3 text-sm">التسعير المدفوع غير مفعّل حاليًا؛ عمليات الذكاء الاصطناعي لا تُخصم من رصيدك.</p>}
      <div className="grid grid-cols-2 gap-2">
        <Stat label="الرصيد المدفوع" value={egp(a.balance)} />
        <Stat label="المحجوز لعمليات جارية" value={egp(a.held)} />
        <Stat label="المتاح للاستخدام" value={egp(a.available)} />
        <Stat label="رصيد التجربة المجاني" value={`${nf.format(a.trialTokens)} توكن`} hint={a.trialHeld ? `محجوز: ${nf.format(a.trialHeld)}` : undefined} />
        <Stat label="استهلاك اليوم" value={egp(d.summary.today.egp)} hint={`${d.summary.today.ops} عملية`} />
        <Stat label="استهلاك الشهر" value={egp(d.summary.month.egp)} hint={`${d.summary.month.ops} عملية · ${nf.format(d.summary.month.tokens)} توكن`} />
        <Stat label="إجمالي الشحنات المعتمدة" value={egp(a.totalDeposits)} />
        <Stat label="إجمالي ما دفعته للذكاء الاصطناعي" value={egp(a.totalCharged)} />
      </div>
      <SupportCard current={d.support ? { code: d.support.code, percent: Number(d.support.support_percent), at: d.support.activated_at } : null} canEdit={canPay} />
      <DepositCard min={Number(d.settings.min_deposit_egp)} numbers={d.cashNumbers} canPay={canPay} last={d.deposits[0] ?? null} />
      <AccordionBox title="طلبات الشحن">
        {!d.deposits.length ? <p className="text-sm text-muted-foreground">لا توجد طلبات.</p> : d.deposits.map((x) => (
          <div key={x.id} className="flex flex-wrap justify-between gap-2 border-b py-2 text-sm last:border-0">
            <span>{egp(Number(x.amount_egp))} · {fmtDate(x.created_at)}</span>
            <Badge variant={x.status === "rejected" ? "destructive" : x.status === "approved" ? "default" : "secondary"}>{DEPOSIT_STATUS[x.status]}</Badge>
            {x.rejection_reason && <p className="w-full text-xs text-destructive">سبب الرفض: {x.rejection_reason}</p>}
          </div>
        ))}
      </AccordionBox>
      <AccordionBox title="سجل الحركات المالية">
        {!d.ledger.length ? <p className="text-sm text-muted-foreground">لا توجد حركات.</p> : d.ledger.map((t) => (
          <div key={t.id} className="flex justify-between gap-2 border-b py-2 text-sm last:border-0">
            <span>{t.kind === "credit" ? "إضافة" : "خصم"} · {t.source === "deposit" ? "شحن" : t.source === "ai_usage" ? OP_LABEL[t.description ?? ""] ?? "ذكاء اصطناعي" : "تسوية إدارية"}</span>
            <span className="text-muted-foreground" dir="ltr">{t.kind === "credit" ? "+" : "-"}{Number(t.amount_egp).toFixed(4)} → {Number(t.balance_after).toFixed(2)} · {fmtDate(t.created_at)}</span>
          </div>
        ))}
      </AccordionBox>
      <AccordionBox title="سجل استهلاك الذكاء الاصطناعي">
        {!d.charges.length ? <p className="text-sm text-muted-foreground">لا يوجد استهلاك بعد.</p> : (
          <div className="space-y-2">
            {d.charges.map((c) => (
              <div key={c.id} className="space-y-1 rounded-lg border p-2 text-xs">
                <div className="flex flex-wrap justify-between gap-1">
                  <span className="font-semibold">{OP_LABEL[c.operation] ?? c.operation}</span>
                  <span className="text-muted-foreground">{fmtDate(c.created_at)}</span>
                </div>
                <p className="text-muted-foreground" dir="ltr">{c.model} · in {nf.format(Number(c.input_tokens ?? 0))} · out {nf.format(Number(c.output_tokens ?? 0))}</p>
                <div className="flex flex-wrap gap-1">
                  <Badge variant="outline">{FUNDING_LABEL[c.funding] ?? c.funding}</Badge>
                  {c.status !== "settled" && <Badge variant="destructive">{c.status === "unmetered" ? "بدون قياس — لم يُخصم" : "فشلت — لم يُخصم"}</Badge>}
                  {c.funding === "paid" && c.status === "settled" && <Badge variant="secondary">المخصوم {egp(Number(c.user_charge_egp))}</Badge>}
                  {Number(c.support_percent) > 0 && <Badge variant="secondary">دعم Rady Ads {Number(c.support_percent)}%</Badge>}
                  {c.funding === "trial" && <Badge variant="secondary">{nf.format(Number(c.trial_tokens_used))} توكن تجربة</Badge>}
                  {c.balance_after != null && <span className="text-muted-foreground">الرصيد بعدها {egp(Number(c.balance_after))}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </AccordionBox>
    </div>
  );
}

function SupportCard({ current, canEdit }: { current: { code: string; percent: number; at: string } | null; canEdit: boolean }) {
  const s = useScope();
  const act = useActivateSupport();
  const [code, setCode] = useState("");
  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <p className="font-semibold">كود دعم Rady Ads</p>
      {current ? (
        <p className="text-sm">تتحمل Rady Ads <strong>{current.percent}%</strong> من تكلفة عمليات الذكاء الاصطناعي المدفوعة لحسابك. (الكود {current.code} · منذ {fmtDate(current.at, false)})</p>
      ) : <p className="text-sm text-muted-foreground">أدخل كود الدعم لتتحمل Rady Ads نسبة من تكلفة عمليات الذكاء الاصطناعي المدفوعة.</p>}
      {canEdit && (
        <form className="flex gap-2" onSubmit={(e) => {
          e.preventDefault();
          act.mutate({ workspaceId: s.workspaceId, code }, { onSuccess: (r) => { toast.success(`تم تفعيل الدعم بنسبة ${r.percent}%`); setCode(""); }, onError: (er) => toast.error(er.message) });
        }}>
          <Input dir="ltr" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="RADY-XXXXXX" aria-label="كود الدعم" />
          <Button type="submit" disabled={act.isPending || code.trim().length < 3}>تفعيل الدعم</Button>
        </form>
      )}
    </Card>
  );
}

function DepositCard({ min, numbers, canPay, last }: { min: number; numbers: { id: string; method: string; number: string; owner_name: string | null }[]; canPay: boolean; last: { status: string; amount_egp: number; rejection_reason: string | null } | null }) {
  const s = useScope();
  const create = useCreateDeposit();
  const [amount, setAmount] = useState(String(min));
  const [num, setNum] = useState(numbers[0]?.id ?? "");
  const [sender, setSender] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const viewReceipt = useReceiptUrl();
  void viewReceipt;
  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <p className="font-semibold">شحن الرصيد</p>
      {last && <p className="text-xs text-muted-foreground">آخر طلب: {egp(Number(last.amount_egp))} — {DEPOSIT_STATUS[last.status]}{last.rejection_reason ? ` (${last.rejection_reason})` : ""}</p>}
      {!numbers.length ? <p className="text-sm text-muted-foreground">لا توجد أرقام تحويل متاحة حاليًا.</p> : (
        <div className="space-y-1">
          <p className="text-sm">حوّل المبلغ إلى أحد الأرقام التالية ثم ارفع صورة الإيصال:</p>
          {numbers.map((n) => (
            <label key={n.id} className="flex items-center gap-2 rounded-lg border p-2 text-sm">
              <input type="radio" name="cash" checked={num === n.id} onChange={() => setNum(n.id)} />
              <span dir="ltr" className="font-mono">{n.number}</span>
              <span className="text-muted-foreground">{n.method === "vodafone_cash" ? "فودافون كاش" : n.method}{n.owner_name ? ` · ${n.owner_name}` : ""}</span>
            </label>
          ))}
        </div>
      )}
      {canPay ? (
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          const v = Number(amount);
          if (!(v >= min)) { toast.error(`أقل مبلغ للشحن ${min} جنيه`); return; }
          if (!file) { toast.error("ارفع صورة إيصال التحويل"); return; }
          if (file.size > 5 * 1024 * 1024) { toast.error("حجم الإيصال أكبر من 5 ميجابايت"); return; }
          create.mutate({ workspaceId: s.workspaceId, amount: v, cashNumberId: num || null, senderNumber: sender, fileBase64: await fileToBase64(file), mime: file.type },
            { onSuccess: () => { toast.success("تم إرسال طلب الشحن للمراجعة"); setFile(null); setSender(""); }, onError: (er) => toast.error(er.message) });
        }}>
          <Field label={`المبلغ بالجنيه (الحد الأدنى ${min})`}><Input type="number" min={min} step="1" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
          <Field label="الرقم الذي حوّلت منه"><Input dir="ltr" inputMode="tel" value={sender} onChange={(e) => setSender(e.target.value)} placeholder="01xxxxxxxxx" /></Field>
          <Field label="صورة إيصال التحويل"><Input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
          <Button type="submit" disabled={create.isPending || !numbers.length}>{create.isPending ? "جارٍ الإرسال…" : "إرسال طلب الشحن"}</Button>
          <p className="text-xs text-muted-foreground">لا يُضاف الرصيد إلا بعد مراجعة الإيصال واعتماده.</p>
        </form>
      ) : <p className="text-xs text-muted-foreground">طلب الشحن متاح لمالك الحساب أو المدير.</p>}
    </Card>
  );
}
