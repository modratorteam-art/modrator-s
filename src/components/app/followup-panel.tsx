import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { followupQuery, usePreviewMigration, useRunMigration, useSaveFollowup, useUndoMigration } from "@/lib/followup";
import { DEFAULT_FOLLOWUP, type FollowupSettings, type MigrationPreview } from "@/core/workflow/followup";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Field } from "@/components/app/states";

export function FollowupPanel() {
  const s = useScope();
  const canEdit = s.role === "owner" || s.role === "admin";
  const q = useQuery(followupQuery(s));
  const save = useSaveFollowup(s);
  const [v, setV] = useState<FollowupSettings>(DEFAULT_FOLLOWUP);
  useEffect(() => { if (q.data) setV(q.data); }, [q.data]);
  const sw = (k: keyof FollowupSettings, label: string) => (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span>{label}</span>
      <Switch disabled={!canEdit} checked={Boolean(v[k])} onCheckedChange={(c) => setV({ ...v, [k]: c })} />
    </label>
  );
  return (
    <Card className="mt-10 space-y-4 p-5" dir="rtl">
      <h2 className="text-base font-bold text-brand-deep">المتابعة التلقائية</h2>
      <p className="text-sm text-muted-foreground">الانتظار والتذكير والتحويل لموظف تعمل تلقائيًا بدون بناء مسارات.</p>
      {sw("enabled", "تشغيل المتابعة التلقائية")}
      <div className="grid grid-cols-2 gap-2">
        <Field label="الانتظار قبل التذكير (دقيقة)"><Input type="number" min={1} disabled={!canEdit} value={v.wait_minutes} onChange={(e) => setV({ ...v, wait_minutes: Number(e.target.value) })} /></Field>
        <Field label="أقصى عدد تذكيرات"><Input type="number" min={0} max={10} disabled={!canEdit} value={v.max_reminders} onChange={(e) => setV({ ...v, max_reminders: Number(e.target.value) })} /></Field>
      </div>
      {sw("handoff_after_reminders", "تحويل لموظف بعد انتهاء التذكيرات")}
      {sw("handoff_on_conflict", "تحويل لموظف عند تعارض غير محسوم (وإلا يُحجز الرد للمراجعة)")}
      {sw("handoff_on_missing_data", "تحويل لموظف عند تعذر جلب البيانات (وإلا يُحجز الرد للمراجعة)")}
      {sw("pause_after_handoff", "إيقاف الرد الآلي بعد التحويل")}
      {canEdit && <Button size="sm" disabled={save.isPending} onClick={() => save.mutate(v, { onSuccess: () => toast.success("تم حفظ المتابعة التلقائية"), onError: (e) => toast.error(e.message) })}>{save.isPending ? "جارٍ الحفظ…" : "حفظ"}</Button>}
      {canEdit && <MigrationBox />}
    </Card>
  );
}

function MigrationBox() {
  const s = useScope();
  const preview = usePreviewMigration(s);
  const run = useRunMigration(s);
  const undo = useUndoMigration(s);
  const p = preview.data;
  const err = (e: Error) => toast.error(e.message);
  return (
    <div className="space-y-2 border-t pt-3">
      <h3 className="text-sm font-semibold">نقل المسارات القديمة</h3>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={preview.isPending} onClick={() => preview.mutate(undefined, { onError: err })}>معاينة النقل</Button>
        {p?.canUndo && <Button size="sm" variant="ghost" disabled={undo.isPending} onClick={() => {
          if (!confirm("إعادة المسارات القديمة وإيقاف المتابعة التلقائية؟")) return;
          undo.mutate(undefined, { onSuccess: (r) => { toast.success(`أُعيد ${r.restored} مسار`); preview.reset(); }, onError: err });
        }}>التراجع عن النقل</Button>}
      </div>
      {p && (p.flows.length === 0 ? <p className="text-sm text-muted-foreground">لا توجد مسارات قديمة نشطة للنقل.</p> : (
        <div className="space-y-2">
          {p.flows.map((f: MigrationPreview) => (
            <div key={f.flowId} className="rounded-lg border p-2 text-sm">
              <p className="font-semibold">{f.name}</p>
              <p className="text-xs text-muted-foreground">مهلات الانتظار: {f.waits.length ? f.waits.join("، ") + " دقيقة" : "لا يوجد"} · تذكيرات: {f.reminders} · تحويل لموظف: {f.handoff ? "نعم" : "لا"}</p>
              {f.suggestions.length > 0 && <p className="text-xs">بطاقات مقترحة للمراجعة (لن تُحفظ تلقائيًا): {f.suggestions.join(" · ")}</p>}
            </div>
          ))}
          <p className="text-xs text-muted-foreground">الإعدادات بعد النقل: انتظار {p.settings.wait_minutes} دقيقة · {p.settings.max_reminders} تذكير · تحويل بعد التذكيرات: {p.settings.handoff_after_reminders ? "نعم" : "لا"}. المحادثات الجارية تُكمل على مسارها القديم.</p>
          <Button size="sm" disabled={run.isPending} onClick={() => run.mutate(undefined, { onSuccess: (r) => { toast.success(`نُقل ${r.moved} مسار — محفوظة ويمكن التراجع`); preview.mutate(); }, onError: err })}>تأكيد النقل</Button>
        </div>
      ))}
    </div>
  );
}
