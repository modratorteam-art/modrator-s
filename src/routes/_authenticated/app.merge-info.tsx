import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ActiveSwitch } from "@/components/app/active-switch";
import { useScope } from "@/lib/scope";
import { emptyMergeInfo, mergeInfoQuery, useDeleteMergeInfo, useSaveMergeInfo, type MergeInfoDraft, type MergeInfoRow } from "@/lib/merge-info";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { GuidanceMediaEditor, GuidanceMediaList } from "@/components/app/guidance-media-editor";
import { parseAttachments } from "@/core/media";
import { LoadingState, ErrorState, EmptyState, PageHeader } from "@/components/app/states";
import { subsectionId } from "@/core/cards/identifiers";

export const Route = createFileRoute("/_authenticated/app/merge-info")({
  head: () => ({
    meta: [
      { title: "صفحة دمج المعلومات — Modrator" },
      { name: "description", content: "المعلومات اللي محرك الردود بيقرأها: أقسام وتفريعات وقيم" },
      { property: "og:title", content: "صفحة دمج المعلومات — Modrator" },
      { property: "og:description", content: "المعلومات اللي محرك الردود بيقرأها: أقسام وتفريعات وقيم" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MergeInfoPage,
});

const FIELDS: { key: keyof MergeInfoDraft; label: string; long?: boolean; required?: boolean }[] = [
  { key: "section_name", label: "اسم القسم (المعلومة الرئيسية)", required: true },
  { key: "section_id", label: "المعرّف الأساسي", required: true },
  { key: "subsection_name", label: "التفريع الأول (العنوان الفرعي)" },
  { key: "subsection_id", label: "معرّف التفريع الأول" },
  { key: "info_name", label: "اسم المعلومة (التفريع الثاني)", required: true },
  { key: "info_id", label: "معرّف المعلومة", required: true },
  { key: "info_value", label: "قيمة المعلومة", long: true, required: true },
  { key: "use_when", label: "تُستخدم متى", long: true },
  { key: "do_not_use_when", label: "لا تُستخدم متى", long: true },
  { key: "usage_conditions", label: "شروط الاستخدام", long: true },
  { key: "use_with_whom", label: "تُستخدم مع مين" },
  { key: "do_not_use_with_whom", label: "لا تُستخدم مع مين" },
  { key: "priority", label: "الأولوية" },
  { key: "source_method", label: "طريقة المصدر" },
];

function MergeInfoPage() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(mergeInfoQuery(s));
  const save = useSaveMergeInfo(s);
  const del = useDeleteMergeInfo(s);
  const [draft, setDraft] = useState<MergeInfoDraft | null>(null);
  const [showIndex, setShowIndex] = useState(false);
  const [uploading, setUploading] = useState(false);
  const canEdit = s.role === "owner" || s.role === "admin";

  function changeField(key: keyof MergeInfoDraft, value: string) {
    if (!draft) return;
    const next = { ...draft, [key]: value };
    if (key === "subsection_name" || key === "section_id") {
      next.subsection_id = subsectionId({ ...next, subsection_id: "" }, (data ?? []).filter((entry) => entry.id !== draft.id));
    }
    setDraft(next);
  }

  const sections = new Map<string, { name: string; subs: Map<string, MergeInfoRow[]> }>();
  for (const r of data ?? []) {
    const sec = sections.get(r.section_id) ?? { name: r.section_name, subs: new Map() };
    const k = r.subsection_name || "—";
    sec.subs.set(k, [...(sec.subs.get(k) ?? []), r]);
    sections.set(r.section_id, sec);
  }

  function submit() {
    if (!draft) return;
    const hasMedia = parseAttachments(draft.attachments).length > 0;
    const miss = FIELDS.find((f) => f.required && !(f.key === "info_value" && hasMedia) && !String(draft[f.key] ?? "").trim());
    if (miss) { toast.error(`اكتب: ${miss.label}`); return; }
    save.mutate(draft, { onSuccess: () => { toast.success("اتحفظت"); setDraft(null); }, onError: (e) => toast.error(e.message) });
  }

  if (draft) {
    return (
      <div dir="rtl" className="space-y-3">
        <PageHeader title={draft.id ? "تعديل معلومة" : "معلومة جديدة"} />
        <Card className="space-y-3 p-4">
          {FIELDS.map((f) => (
            <label key={f.key} className="block space-y-1 text-sm">
              <span className="font-medium">{f.label}{f.required && " *"}</span>
              {f.long
                ? <Textarea value={String(draft[f.key] ?? "")} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
                : <Input value={String(draft[f.key] ?? "")} onChange={(e) => changeField(f.key, e.target.value)} />}
            </label>
          ))}
          <div className="space-y-1 text-sm">
            <span className="font-medium">صور وتسجيلات صوتية (تتبعت للعميل مع المعلومة)</span>
            <GuidanceMediaEditor scope={s} label="المعلومة" value={parseAttachments(draft.attachments)} onChange={(a) => setDraft((d) => d && ({ ...d, attachments: a as never }))} onBusy={setUploading} />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={draft.status === "active"} onChange={(e) => setDraft({ ...draft, status: e.target.checked ? "active" : "inactive" })} />
            مفعّلة (المحرك يقرأها)
          </label>
          <div className="flex gap-2">
            <Button onClick={submit} disabled={save.isPending || uploading}>حفظ</Button>
            <Button variant="outline" onClick={() => setDraft(null)}>إلغاء</Button>
          </div>
        </Card>
      </div>
    );
  }

  const active = (data ?? []).filter((r) => r.status === "active");
  return (
    <div dir="rtl" className="space-y-3">
      <PageHeader title="صفحة دمج المعلومات" subtitle="المعلومات المفعّلة هنا هي اللي محرك الردود بيقرأها" />
      <div className="flex flex-wrap gap-2">
        {canEdit && <Button onClick={() => setDraft(emptyMergeInfo())}>إضافة معلومة</Button>}
        <Button variant="outline" onClick={() => setShowIndex((v) => !v)}>{showIndex ? "إخفاء الفهرس" : "عرض الفهرس اللي بيوصل للمرحلة الأولى"}</Button>
      </div>
      {showIndex && (
        <Card className="overflow-x-auto p-3 text-sm">
          {!active.length ? <p className="text-muted-foreground">مفيش معلومات مفعّلة.</p> : (
            <table className="w-full text-right">
              <thead><tr><th>اسم المعلومة</th><th>المعرّف الأساسي</th><th>التفريع الأول</th><th>التفريع الثاني</th></tr></thead>
              <tbody>{active.map((r) => <tr key={r.id} className="border-t"><td>{r.info_name}</td><td>{r.section_id}</td><td>{r.subsection_name}</td><td>{r.info_name}</td></tr>)}</tbody>
            </table>
          )}
        </Card>
      )}
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.length ? (
        <EmptyState title="لسه مفيش معلومات" hint="ضيف أول معلومة عشان المحرك يستخدمها في الردود." />
      ) : (
        [...sections.entries()].map(([id, sec]) => (
          <Card key={id} className="space-y-3 p-4">
            <p className="font-bold">{sec.name} <span className="text-xs text-muted-foreground">({id})</span></p>
            {[...sec.subs.entries()].map(([sub, rows]) => (
              <div key={sub} className="space-y-2 border-r-2 pr-3">
                <p className="text-sm font-semibold">{sub}</p>
                {rows.map((r) => (
                  <div key={r.id} className="rounded-md border p-2 text-sm">
                    <div className="flex items-center justify-between gap-2"><p className="min-w-0 font-medium">{r.info_name}</p><ActiveSwitch scope={s} source="merge_info_entries" id={r.id} active={r.status === "active"} disabled={!canEdit} /></div>
                    <p className="whitespace-pre-wrap text-muted-foreground">{r.info_value}</p>
                    {parseAttachments(r.attachments).length > 0 && <div className="mt-2"><GuidanceMediaList value={parseAttachments(r.attachments)} /></div>}
                    {canEdit && (
                      <div className="mt-2 flex gap-2">
                        <Button size="sm" variant="secondary" onClick={() => { const { workspace_id: _w, system: _s, created_at: _c, updated_at: _u, ...d } = r; setDraft({ ...d, subsection_id: subsectionId(d, data ?? []) }); }}>تعديل</Button>
                        <Button size="sm" variant="destructive" disabled={del.isPending} onClick={() => { if (confirm("حذف المعلومة؟")) del.mutate(r.id, { onError: (e) => toast.error(e.message) }); }}>حذف</Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ))}
          </Card>
        ))
      )}
    </div>
  );
}
