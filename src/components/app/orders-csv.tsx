// Orders page toolbar: download all orders as CSV, and upload a CSV to change order statuses in bulk.
import { useRef, useState } from "react";
import { Download, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useScope } from "@/lib/scope";
import { ORDER_STATUS } from "@/lib/format";
import { useImportOrderStatuses } from "@/lib/operations";
import { useFlushPixel } from "@/lib/pixel";
import { ordersToCsv, parseCsv, planStatusImport, type CsvOrder, type ImportPlan } from "@/lib/orders-csv";

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function OrdersCsvBar({ orders }: { orders: (CsvOrder & { is_test: boolean })[] }) {
  const s = useScope();
  const canEdit = s.role === "owner" || s.role === "admin";
  const input = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const apply = useImportOrderStatuses(s);
  const pixel = useFlushPixel(s);

  const download = () => {
    const real = orders.filter((o) => !o.is_test);
    if (!real.length) { toast.info("لا توجد طلبات للتنزيل"); return; }
    const day = new Date().toISOString().slice(0, 10);
    downloadBlob(new Blob([ordersToCsv(real, ORDER_STATUS)], { type: "text/csv;charset=utf-8" }), `orders-${day}.csv`);
  };

  const onFile = async (f: File | undefined) => {
    if (input.current) input.current.value = "";
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast.error("الملف أكبر من 5 ميجا"); return; }
    try {
      setPlan(planStatusImport(parseCsv(await f.text()), orders, ORDER_STATUS));
    } catch {
      toast.error("تعذر قراءة الملف — تأكد إنه CSV");
    }
  };

  const confirm = () => {
    if (!plan?.changes.length) return;
    apply.mutate(plan.changes, {
      onSuccess: ({ applied, failed }) => {
        setPlan(null);
        if (applied) pixel.mutate();
        if (failed) toast.warning(`تم تحديث ${applied} طلب، وتعذر تحديث ${failed} (ربما تغيرت حالتها أو لا تملك صلاحية)`);
        else toast.success(`تم تحديث حالة ${applied} طلب`);
      },
      onError: (e) => toast.error(`فشل التحديث: ${e.message}`),
    });
  };

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        <Button size="sm" variant="outline" className="gap-1.5" onClick={download}><Download className="size-4" />تنزيل CSV</Button>
        {canEdit && (
          <>
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => input.current?.click()}><Upload className="size-4" />رفع حالات الطلبات (CSV)</Button>
            <input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-label="ملف CSV لحالات الطلبات" onChange={(e) => onFile(e.target.files?.[0])} />
          </>
        )}
      </div>
      {canEdit && <p className="-mt-2 mb-4 text-xs text-muted-foreground">نزّل الملف، غيّر عمود «الحالة» فقط، ثم ارفعه. باقي الأعمدة لا تتغير.</p>}

      <Dialog open={!!plan} onOpenChange={(o) => !o && !apply.isPending && setPlan(null)}>
        <DialogContent dir="rtl" className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>مراجعة تحديث الحالات</DialogTitle>
            <DialogDescription>
              {plan ? `${plan.changes.length} طلب ستتغير حالته · ${plan.unchanged} بدون تغيير${plan.errors.length ? ` · ${plan.errors.length} سطر به مشكلة` : ""}` : ""}
            </DialogDescription>
          </DialogHeader>
          {plan && plan.changes.length > 0 && (
            <ul className="space-y-1 text-sm">
              {plan.changes.slice(0, 200).map((c) => (
                <li key={c.id} className="flex justify-between gap-2 rounded-md bg-muted/50 px-2 py-1">
                  <span dir="ltr">{c.reference ?? c.id.slice(0, 8)}</span>
                  <span>{ORDER_STATUS[c.from]} ← {ORDER_STATUS[c.to]}</span>
                </li>
              ))}
              {plan.changes.length > 200 && <li className="text-xs text-muted-foreground">و{plan.changes.length - 200} طلب آخر…</li>}
            </ul>
          )}
          {plan && plan.errors.length > 0 && (
            <div className="space-y-1 rounded-md border border-destructive/40 p-2 text-xs text-destructive">
              <p className="font-medium">هذه الأسطر لن تُطبق:</p>
              {plan.errors.slice(0, 50).map((e, i) => <p key={i}>سطر {e.line}: {e.message}</p>)}
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="ghost" disabled={apply.isPending} onClick={() => setPlan(null)}>إلغاء</Button>
            <Button disabled={!plan?.changes.length || apply.isPending} onClick={confirm}>
              {apply.isPending ? "جارٍ التحديث…" : `تطبيق ${plan?.changes.length ?? 0} تغيير`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
