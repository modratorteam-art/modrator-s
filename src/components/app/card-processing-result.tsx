import { Link } from "@tanstack/react-router";
import { Check, Circle, Loader2, AlertCircle } from "lucide-react";
import type { CardRun } from "@/lib/card-processing";
import type { Json } from "@/integrations/supabase/types";

const stages = ["إدخال المحتوى", "فهم وتحليل المحتوى", "تفكيك وتصنيف المحتوى", "تجهيز ملف المطابقة", "المطابقة واتخاذ القرار", "تنفيذ القرارات والتحقق"];
const statuses: Record<string, string> = { success: "نجح", failed: "فشل", partial: "جزئي", stopped: "متوقف" };

/** Owner-facing notifications are derived only from verified execution rows. */
export function processingNotifications(run: CardRun, originEntryId?: string): string[] {
  if (run.status !== "done" || !Array.isArray(run.execution)) return [];
  return run.execution.flatMap((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const result = raw as { [key: string]: Json | undefined };
    if (result["status"] !== "success" || result["verified"] !== true) return [];
    const decision = result["decision"];
    const data = result["data"];
    if (!decision || typeof decision !== "object" || Array.isArray(decision) || !data || typeof data !== "object" || Array.isArray(data)) return [];
    const kind = (decision as { [key: string]: Json | undefined })["kind"];
    const name = (data as { [key: string]: Json | undefined })["info_name"];
    const id = (data as { [key: string]: Json | undefined })["id"];
    if (typeof name !== "string" || !name.trim()) return [];
    if (kind === "create") return [`تم إنشاء معلومة جديدة: ${name.trim()}`];
    if (kind === "update") return [originEntryId && id !== originEntryId ? `تم تحديث معلومة أخرى: ${name.trim()}` : `تم تحديث المعلومة: ${name.trim()}`];
    return [];
  });
}

export function CardProcessingResult({ run }: { run: CardRun }) {
  const execution = Array.isArray(run.execution) ? run.execution.filter((r): r is { [key: string]: Json | undefined } => r !== null && typeof r === "object" && !Array.isArray(r)) : [];
  return (
    <section aria-label="نتيجة معالجة البطاقة" className="min-w-0 space-y-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{run.status === "running" ? "جارٍ معالجة البطاقة" : run.status === "failed" ? "توقفت معالجة البطاقة" : "نتيجة معالجة البطاقة"}</h3>
        <span className="text-xs text-muted-foreground">{new Date(run.created_at).toLocaleString("ar-EG")}</span>
      </div>
      <ol className="grid gap-2 sm:grid-cols-2" aria-label="مراحل المعالجة">
        {stages.map((label, i) => {
          const done = run.status === "done" || i + 1 < run.stage;
          const current = i + 1 === run.stage;
          const failed = current && run.status === "failed";
          const Icon = done ? Check : failed ? AlertCircle : current ? Loader2 : Circle;
          return <li key={label} aria-current={current ? "step" : undefined} className={`flex items-center gap-2 text-sm ${failed ? "text-destructive" : done || current ? "text-foreground" : "text-muted-foreground"}`}>
            <Icon className={`size-4 shrink-0 ${current && run.status === "running" ? "animate-spin motion-reduce:animate-none" : ""}`} />
            <span>{i + 1}. {label}</span>
          </li>;
        })}
      </ol>
      {run.error && <p role="alert" className="break-words text-sm text-destructive">{run.error}</p>}
      {run.report && <div className="whitespace-pre-wrap break-words border-t pt-4 text-sm leading-relaxed">{run.report}</div>}
      {execution.length > 0 && <div className="space-y-3 border-t pt-3">
        <h4 className="text-sm font-semibold">نتائج التنفيذ الفعلية</h4>
        {execution.map((r, i) => <div key={i} className="space-y-1 border-b pb-3 text-sm last:border-b-0">
          <p className="font-medium">{String(r["action"] ?? "قرار")} — {statuses[String(r["status"])] ?? String(r["status"])}</p>
          <p className="break-words">{String(r["result"] ?? "")}</p>
          <p className="text-muted-foreground">{r["verified"] === true ? "تم التحقق من النتيجة المحفوظة" : "لم يتم التحقق من التنفيذ"}</p>
          {Boolean(r["reason"]) && <p className="break-words text-destructive">{String(r["reason"])}</p>}
          {Boolean(r["next_step"]) && <p>الخطوة التالية: {String(r["next_step"])}</p>}
          <details><summary className="cursor-pointer text-muted-foreground">البيانات الناتجة</summary><pre dir="auto" className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{JSON.stringify(r["data"], null, 2)}</pre></details>
        </div>)}
      </div>}
      {run.status !== "running" && <Link to="/app/merge-info" className="inline-block text-sm text-link underline">عرض المعلومات المحفوظة</Link>}
    </section>
  );
}