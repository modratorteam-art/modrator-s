import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ActiveSwitch } from "@/components/app/active-switch";
import { useScope } from "@/lib/scope";
import { mergeInfoQuery, useDeleteMergeInfo, useSaveMergeInfo, useUpdateMergeInfo, type MergeInfoDraft, type MergeInfoRow, type MergeInfoPatch } from "@/lib/merge-info";
import { cardRunsQuery, useProcessCard, type CardRun } from "@/lib/card-processing";
import { CardProcessingResult, processingNotifications } from "@/components/app/card-processing-result";
import { formatExecutiveValue, humanSummary, reprocessText } from "@/core/cards/human";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Scope } from "@/lib/scope";
import { GuidanceMediaEditor, GuidanceMediaList } from "@/components/app/guidance-media-editor";
import { parseAttachments, type Attachment } from "@/core/media";
import { UnansweredList } from "@/components/app/unanswered-list";
import { FullScreenForm } from "@/components/app/form-shell";
import { Confirm, LoadingState, ErrorState, EmptyState, Field, PageHeader } from "@/components/app/states";
import { ChevronDown, Database, MessageSquareText, Pencil, Check, X } from "lucide-react";

export const Route = createFileRoute("/_authenticated/app/merge-info")({
  head: () => ({
    meta: [
      { title: "بطاقات وبيانات التوجيه — Modrator" },
      { name: "description", content: "المعلومات اللي محرك الردود بيقرأها: أقسام وتفريعات وقيم" },
      { property: "og:title", content: "بطاقات وبيانات التوجيه — Modrator" },
      { property: "og:description", content: "المعلومات اللي محرك الردود بيقرأها: أقسام وتفريعات وقيم" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MergeInfoPage,
});

export const EXECUTIVE_FIELDS: { key: Exclude<keyof MergeInfoDraft, "id" | "attachments" | "notes">; label: string; long?: boolean; required?: boolean; locked?: boolean }[] = [
  { key: "section_name", label: "اسم القسم (المعلومة الرئيسية)" },
  { key: "section_id", label: "المعرّف الأساسي", locked: true },
  { key: "subsection_name", label: "التفريع الأول (العنوان الفرعي)" },
  { key: "subsection_id", label: "معرّف التفريع الأول", locked: true },
  { key: "info_name", label: "اسم المعلومة", required: true },
  { key: "info_id", label: "معرّف المعلومة", locked: true },
  { key: "info_value", label: "قيمة المعلومة", long: true },
  { key: "use_when", label: "تُستخدم متى", long: true },
  { key: "do_not_use_when", label: "لا تُستخدم متى", long: true },
  { key: "usage_conditions", label: "شروط الاستخدام", long: true },
  { key: "use_with_whom", label: "تُستخدم مع مين" },
  { key: "do_not_use_with_whom", label: "لا تُستخدم مع مين" },
  { key: "priority", label: "الأولوية" },
  { key: "source_method", label: "طريقة المصدر" },
  { key: "status", label: "الحالة" },
];

/** Each report edit saves only its field, without reprocessing the guidance. */
export function ExecutiveReport({ row, onSave, scope, pending = false }: { row: MergeInfoRow; onSave?: (patch: MergeInfoPatch) => Promise<void>; scope?: Scope; pending?: boolean }) {
  const [editing, setEditing] = useState<{ key: typeof EXECUTIVE_FIELDS[number]["key"]; value: string } | null>(null);
  const [media, setMedia] = useState<Attachment[] | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const busy = pending || saving || uploading;
  async function persist(patch: MergeInfoPatch) {
    if (!onSave || busy) return;
    setSaving(true);
    try {
      await onSave(patch);
      setEditing(null);
      setMedia(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذّر حفظ التعديل");
    } finally {
      setSaving(false);
    }
  }
  return (
    <dl className="min-w-0 divide-y divide-border/60">
      {EXECUTIVE_FIELDS.map((field) => (
        <div key={field.key} className="grid min-w-0 gap-1.5 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
          <dt className="text-sm text-muted-foreground">{field.label}</dt>
          <dd className="min-w-0 whitespace-pre-wrap text-sm leading-7 [overflow-wrap:anywhere]">
            {editing?.key === field.key ? (
              <div className="flex min-w-0 items-start gap-2">
                {field.key === "status" ? (
                  <Select value={editing.value} disabled={busy} onValueChange={(value) => setEditing({ key: field.key, value })}>
                    <SelectTrigger aria-label={field.label} className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="active">مفعّلة</SelectItem><SelectItem value="inactive">غير مفعّلة</SelectItem></SelectContent>
                  </Select>
                ) : field.long ? (
                  <Textarea aria-label={field.label} dir="auto" rows={4} value={editing.value} disabled={busy} onChange={(e) => setEditing({ key: field.key, value: e.target.value })} className="min-w-0 flex-1 [overflow-wrap:anywhere]" />
                ) : (
                  <Input aria-label={field.label} dir="auto" value={editing.value} disabled={busy} onChange={(e) => setEditing({ key: field.key, value: e.target.value })} className="min-w-0 flex-1" />
                )}
                <Button size="icon" variant="outline" title={`حفظ ${field.label}`} aria-label={`حفظ ${field.label}`} disabled={busy || (field.required && !editing.value.trim())} onClick={() => void persist({ [field.key]: editing.value.trim() })}><Check className="size-4" /></Button>
                <Button size="icon" variant="ghost" title={`إلغاء تعديل ${field.label}`} aria-label={`إلغاء تعديل ${field.label}`} disabled={busy} onClick={() => setEditing(null)}><X className="size-4" /></Button>
              </div>
            ) : (
              <div className="flex min-w-0 items-start justify-between gap-2">
                <span dir="auto" className="min-w-0 [overflow-wrap:anywhere]">{field.key === "status" ? (row.status === "active" ? "مفعّلة" : "غير مفعّلة") : formatExecutiveValue(row[field.key]) || "—"}</span>
                {onSave && !field.locked && <Button size="icon" variant="ghost" title={`تعديل ${field.label}`} aria-label={`تعديل ${field.label}`} disabled={busy || editing !== null || media !== null} onClick={() => setEditing({ key: field.key, value: row[field.key] })}><Pencil className="size-4" /></Button>}
              </div>
            )}
          </dd>
        </div>
      ))}
      <div className="grid min-w-0 gap-1.5 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4">
        <dt className="text-sm text-muted-foreground">الوسائط المرفقة للرد (تنفيذية)</dt>
        <dd className="min-w-0 space-y-2 text-sm leading-7">
          {media !== null && scope ? (
            <>
              <fieldset disabled={saving || pending} className="min-w-0">
                <GuidanceMediaEditor scope={scope} label="بيانات التنفيذ" value={media} onChange={setMedia} onBusy={setUploading} />
              </fieldset>
              <div className="flex gap-2">
                <Button size="icon" variant="outline" title="حفظ المرفقات" aria-label="حفظ المرفقات" disabled={busy} onClick={() => void persist({ attachments: media.map((a) => ({ ...a })) })}><Check className="size-4" /></Button>
                <Button size="icon" variant="ghost" title="إلغاء تعديل المرفقات" aria-label="إلغاء تعديل المرفقات" disabled={busy} onClick={() => setMedia(null)}><X className="size-4" /></Button>
              </div>
            </>
          ) : (
            <>
              {onSave && scope && <Button size="icon" variant="ghost" title="تعديل المرفقات" aria-label="تعديل المرفقات" disabled={busy || editing !== null} onClick={() => setMedia(parseAttachments(row.attachments))}><Pencil className="size-4" /></Button>}
              {parseAttachments(row.attachments).length ? <GuidanceMediaList value={parseAttachments(row.attachments)} /> : <span>لا توجد وسائط مرفقة</span>}
            </>
          )}
        </dd>
      </div>
    </dl>
  );
}

const STICKY = { duration: Infinity, closeButton: true } as const;

function announceProcessing(run: CardRun, originEntryId?: string) {
  if (run.status === "failed") {
    toast.error(run.error || "توقفت المعالجة؛ راجع مراحل التنفيذ", STICKY);
    return;
  }
  const messages = processingNotifications(run, originEntryId);
  if (messages.length) for (const message of messages) toast.success(message, STICKY);
  else toast.success("انتهت المعالجة دون إنشاء أو تحديث معلومات", STICKY);
}

function MergeInfoPage() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(mergeInfoQuery(s));
  const save = useSaveMergeInfo(s);
  const update = useUpdateMergeInfo(s);
  const del = useDeleteMergeInfo(s);
  const process = useProcessCard(s);
  const [runId, setRunId] = useState<string | null>(null);
  const [runOriginId, setRunOriginId] = useState<string | null>(null);
  const runs = useQuery({ ...cardRunsQuery(s), refetchInterval: process.isPending ? 1000 : false });
  const activeRun = runId ? runs.data?.find((r) => r.id === runId) ?? (process.data?.id === runId ? process.data : undefined) : undefined;
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [media, setMedia] = useState<Attachment[]>([]);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [showIndex, setShowIndex] = useState(false);
  const [tab, setTab] = useState<"info" | "unanswered">("info");
  const [openId, setOpenId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const canEdit = s.role === "owner" || s.role === "admin";

  function submitGuidance() {
    const m = media.filter((a) => a.kind === "image" || a.kind === "audio").map((a) => ({ kind: a.kind as "image" | "audio", path: a.path, mime: a.mime }));
    if (!text.trim() && !m.length) { toast.error("اكتب التوجيه أو ارفع صورة/تسجيل"); return; }
    const id = crypto.randomUUID();
    setRunId(id);
    setRunOriginId(null);
    process.mutate({ text: text.trim(), media: m, runId: id }, {
      onSuccess: (run) => {
        announceProcessing(run);
        if (run.status === "done") { setAdding(false); setText(""); setMedia([]); }
      },
      onError: (e) => toast.error(e.message),
    });
  }

  function reprocess(r: MergeInfoRow, human: string) {
    if (!human.trim()) { toast.error("اكتب الوصف"); return; }
    const { workspace_id: _w, system: _s, created_at: _c, updated_at: _u, ...d } = r;
    save.mutate({ ...d, notes: human.trim() }, {
      onSuccess: () => {
        const id = crypto.randomUUID();
        setRunId(id);
        setRunOriginId(r.id);
        process.mutate({ text: reprocessText(r, human), runId: id, originEntryId: r.id }, {
          onSuccess: (run) => {
            announceProcessing(run, r.id);
            if (run.status === "done") setEditing(null);
          },
          onError: (e) => toast.error(e.message),
        });
      },
      onError: (e) => toast.error(e.message),
    });
  }

  if (adding) {
    return (
      <div dir="rtl" className="min-w-0 space-y-5 overflow-x-hidden">
        <PageHeader title="إضافة توجيه" subtitle="اكتب بأسلوبك، والنظام هيفهم ويفكك ويحدّث المعلومات" />
        <Card className="form-canvas min-w-0 space-y-5 overflow-hidden rounded-2xl border-border/80 bg-form-sheet p-4 shadow-soft sm:p-6">
          <Field label="التوجيه">
            <Textarea aria-label="التوجيه" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="مثال: الشحن لمدينة السادات بـ 50 جنيه ويوصل خلال 3 أيام" className="[overflow-wrap:anywhere]" />
          </Field>
          <GuidanceMediaEditor scope={s} label="التوجيه" value={media} onChange={(a) => setMedia(a as Attachment[])} onBusy={setUploading} />
          <div className="flex flex-wrap gap-2 border-t border-border/70 pt-4">
            <Button onClick={submitGuidance} disabled={process.isPending || uploading}>{process.isPending ? "جاري المعالجة…" : "معالجة التوجيه"}</Button>
            <Button variant="outline" disabled={process.isPending} onClick={() => setAdding(false)}>إلغاء</Button>
          </div>
        </Card>
        {process.isPending && !activeRun && <p role="status" className="text-sm text-muted-foreground">جارٍ تسجيل التوجيه وبدء المعالجة…</p>}
        {runs.error && process.isPending && <p role="alert" className="text-sm text-destructive">تعذر تحديث تقدم المعالجة: {runs.error.message}</p>}
        {activeRun && <Card className="min-w-0 rounded-2xl border-border/80 bg-form-sheet px-4 shadow-soft sm:px-6"><CardProcessingResult run={activeRun} /></Card>}
      </div>
    );
  }

  const active = (data ?? []).filter((r) => r.status === "active");
  const busy = save.isPending || update.isPending || process.isPending;
  return (
    <div dir="rtl" className="min-w-0 space-y-5 overflow-x-hidden">
      <PageHeader title="بطاقات وبيانات التوجيه" subtitle="المعلومات المفعّلة هنا هي اللي محرك الردود بيقرأها" />
      <div className="flex gap-2 border-b pb-2">
        <Button size="sm" variant={tab === "info" ? "default" : "ghost"} onClick={() => setTab("info")}>بيانات التوجيه</Button>
        <Button size="sm" variant={tab === "unanswered" ? "default" : "ghost"} onClick={() => setTab("unanswered")}>أسئلة ليس لها رد</Button>
      </div>
      {tab === "unanswered" && <UnansweredList onAddGuidance={(q) => { setText(q); setAdding(true); setTab("info"); }} />}
      <div className={tab === "info" ? "flex flex-wrap gap-2" : "hidden"}>
        {canEdit && <Button onClick={() => setAdding(true)}>إضافة توجيه</Button>}
        <Button variant="outline" onClick={() => setShowIndex((v) => !v)}>{showIndex ? "إخفاء الفهرس" : "عرض الفهرس اللي بيوصل للمرحلة الأولى"}</Button>
      </div>
      {showIndex && (
        <Card className="min-w-0 max-w-full overflow-x-auto rounded-2xl border-border/80 bg-form-sheet p-4 text-sm shadow-soft">
          {!active.length ? <p className="text-muted-foreground">مفيش معلومات مفعّلة.</p> : (
            <table className="w-full min-w-[36rem] text-right">
              <thead><tr><th className="pb-3">اسم المعلومة</th><th className="pb-3">المعرّف الأساسي</th><th className="pb-3">التفريع الأول</th><th className="pb-3">التفريع الثاني</th></tr></thead>
              <tbody>{active.map((r) => <tr key={r.id} className="border-t"><td className="py-2.5">{r.info_name}</td><td className="py-2.5" dir="auto">{r.section_id}</td><td className="py-2.5">{r.subsection_name}</td><td className="py-2.5">{r.info_name}</td></tr>)}</tbody>
            </table>
          )}
        </Card>
      )}
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.length ? (
        <EmptyState title="لسه مفيش معلومات" hint="ضيف أول توجيه عشان المحرك يستخدمه في الردود." />
      ) : (
        <div className="min-w-0 space-y-3.5">
                  {data.map((r) => {
                    const human = humanSummary(r);
                    const isEditing = editing?.id === r.id;
                    const attachments = parseAttachments(r.attachments);
                    return (
                      <div key={r.id} className="min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card shadow-soft">
                        <div role="button" tabIndex={0} aria-label={`فتح ${r.info_name}`} onClick={() => setOpenId(r.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setOpenId(r.id); } }} className="grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-3 bg-card px-5 py-5 transition-colors hover:bg-muted/30">
                          <span className="flex min-w-0 items-center gap-3">
                            <ChevronDown aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                            <h3 dir="auto" className="min-w-0 whitespace-normal text-base font-bold leading-7 text-brand-deep [overflow-wrap:anywhere]">{r.info_name}</h3>
                          </span>
                          <span className="shrink-0" onClick={(e) => e.stopPropagation()}><ActiveSwitch scope={s} source="merge_info_entries" id={r.id} active={r.status === "active"} disabled={!canEdit} /></span>
                        </div>
                        {openId === r.id && <FullScreenForm title={r.info_name} onClose={() => { setOpenId(null); if (isEditing) setEditing(null); }}>
                        <div className="min-w-0 space-y-5 border-t border-border/70 bg-muted/20 p-4 sm:p-5">
                          <section className="min-w-0 space-y-3">
                            <h4 className="flex min-w-0 items-center justify-between gap-3 text-sm font-semibold text-foreground">
                              <span className="flex min-w-0 items-center gap-2.5">
                                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-aqua/15 text-brand"><MessageSquareText className="size-4" /></span>
                                <span className="min-w-0 truncate">التوجيه البشري</span>
                              </span>
                              <span className="shrink-0 text-xs font-normal text-muted-foreground">قابل للتعديل</span>
                            </h4>
                            <div className="min-w-0 space-y-4">
                              {isEditing ? (
                                <Textarea aria-label="التوجيه البشري" dir="auto" value={editing.text} onChange={(e) => setEditing({ id: r.id, text: e.target.value })} className="h-44 min-w-0 resize-none overflow-y-auto bg-field text-[15px] leading-8 [overflow-wrap:anywhere]" />
                              ) : (
                                <p dir="auto" className="h-44 min-w-0 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border/60 bg-muted/20 px-4 py-3 text-[15px] leading-8 [overflow-wrap:anywhere]">{human}</p>
                              )}
                              {attachments.length > 0 && (
                                <section className="min-w-0 space-y-2.5 border-t border-border/60 pt-4">
                                  <h4 className="text-sm font-semibold text-muted-foreground">الوسائط المرفقة</h4>
                                  <GuidanceMediaList value={attachments} />
                                </section>
                              )}
                            </div>
                          {canEdit && (
                            <footer className="flex flex-wrap items-center gap-2.5 border-t border-border/70 pt-4">
                              {isEditing ? (
                                <>
                                  <Button disabled={busy} onClick={() => reprocess(r, editing.text)}>{busy ? "جاري المعالجة…" : "إعادة معالجة"}</Button>
                                  <Button variant="outline" onClick={() => setEditing(null)}>إلغاء</Button>
                                </>
                              ) : (
                                <Button variant="secondary" onClick={() => setEditing({ id: r.id, text: human })}>تعديل التوجيه</Button>
                              )}
                              <Confirm
                                trigger={<Button variant="ghost" disabled={del.isPending} className="text-destructive hover:bg-destructive/10 hover:text-destructive">حذف</Button>}
                                title="حذف المعلومة؟"
                                description="المعلومة دي هتتحذف ولن تكون متاحة لمحرك الردود."
                                confirmLabel="حذف"
                                destructive
                                onConfirm={() => del.mutate(r.id, { onError: (e) => toast.error(e.message) })}
                              />
                            </footer>
                          )}
                            {isEditing && runOriginId === r.id && process.isPending && !activeRun && <p role="status" className="text-sm text-muted-foreground">جارٍ تسجيل التعديل وبدء المعالجة…</p>}
                            {isEditing && runOriginId === r.id && runs.error && process.isPending && <p role="alert" className="text-sm text-destructive">تعذر تحديث تقدم المعالجة: {runs.error.message}</p>}
                            {isEditing && runOriginId === r.id && activeRun && <div className="rounded-lg border border-border/70 bg-card px-4"><CardProcessingResult run={activeRun} /></div>}
                          </section>
                          <details className="group/execution min-w-0 overflow-hidden rounded-lg border border-border/70 bg-card">
                            <summary className="flex min-w-0 cursor-pointer list-none items-center gap-2.5 p-4 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                              <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Database className="size-4" /></span>
                              <span className="min-w-0 flex-1 truncate">بيانات التنفيذ</span>
                              <ChevronDown aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open/execution:rotate-180 motion-reduce:transition-none" />
                            </summary>
                            <div className="min-w-0 border-t border-border/70 px-4">
                            <ExecutiveReport row={r} scope={s} pending={busy} {...(canEdit ? { onSave: async (patch: MergeInfoPatch) => {
                              await update.mutateAsync({ id: r.id, patch });
                              toast.success("تم حفظ التعديل");
                            } } : {})} />
                            </div>
                          </details>
                        </div>
                        </FullScreenForm>}
                      </div>
                    );
                  })}
        </div>
      )}
    </div>
  );
}
