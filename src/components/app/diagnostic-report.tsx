import { ChevronDown } from "lucide-react";
import type { DiagnosticReport } from "@/core/inquiry";

/** Optional record details, collapsed by default so the chat stays a conversation. Only sections with recorded content are listed. */
export function DiagnosticReportView({ report }: { report: DiagnosticReport }) {
  const shown = report.sections.filter((s) => s.status === "available" && (s.content || s.record));
  if (!shown.length) return null;
  return (
    <details className="group rounded-lg border bg-muted/30 text-xs">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 px-2.5 py-1.5 text-muted-foreground">
        <ChevronDown className="size-3.5 transition-transform group-open:rotate-180" />
        تفاصيل من السجلات
      </summary>
      <div className="space-y-2 border-t p-2.5 leading-6">
        {shown.map((s) => (
          <div key={s.key} className="space-y-1">
            <p className="font-medium">{s.title}</p>
            {s.content && <p className="whitespace-pre-wrap">{s.content}</p>}
            {s.record && <blockquote className="whitespace-pre-wrap rounded-md border-s-4 border-primary/50 bg-muted p-2">{s.record}</blockquote>}
          </div>
        ))}
      </div>
    </details>
  );
}
