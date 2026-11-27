// Guidance card editor (full screen) — shared by the cards screen and the test chat ("تعديل" on a reply).
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { type CardDraft, type GuidanceCardRow } from "@/lib/guidance";
import { useQuery } from "@tanstack/react-query";
import { cardRunsQuery, useProcessCard } from "@/lib/card-processing";
import { CardProcessingResult } from "./card-processing-result";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MultiSelect } from "@/components/app/multi-select";
import { FullScreenForm, FormSection, useFormSections } from "@/components/app/form-shell";
import { Type, MessageSquareText, Globe } from "lucide-react";
import { TitleCombobox } from "@/components/app/title-combobox";
import { GuidanceMediaEditor } from "@/components/app/guidance-media-editor";
import { parseAttachments } from "@/core/media";

export const emptyCard: CardDraft = { title: "", description: "", item_ids: [], dont_text: "", status: "active", resolve_text: null };


export function CardEditor({ draft, cards, onClose, onSaved, context }: {
  draft: CardDraft; items: { id: string; name: string }[]; cards: GuidanceCardRow[]; onClose: () => void; onSaved?: () => void; context?: ReactNode;
}) {
  const s = useScope();
  const save = useProcessCard(s);
  const sec = useFormSections();
  const [v, setV] = useState<CardDraft>(draft);
  const [runId, setRunId] = useState<string | null>(null);
  const runs = useQuery({ ...cardRunsQuery(s), refetchInterval: save.isPending ? 1000 : false });
  const run = save.data ?? runs.data?.find((r) => r.id === runId);
  const [uploading, setUploading] = useState(false);
  const media = parseAttachments(v.do_media);
  const busy = save.isPending || uploading;

  function submit() {
    if (busy) return;
    if (!v.description.trim() && !media.length) { toast.error("اكتب محتوى البطاقة أو أضف صورة/صوت"); return; }
    const id = crypto.randomUUID();
    setRunId(id);
    const current = cards.find((c) => c.id === v.id);
    const expectedVersion = run?.card_version ?? current?.version;
    save.mutate({ text: v.description, media: media.map(({ kind, path, mime }) => ({ kind, path, mime })), title: v.title, runId: id, ...(v.id ? { cardId: v.id } : {}), ...(expectedVersion ? { expectedVersion } : {}) }, {
      onSuccess: async (r) => {
        setV((old) => ({ ...old, id: r.card_id }));
        if (r.status === "done") toast.success("انتهت معالجة البطاقة؛ التقرير ظاهر بالأسفل");
        else toast.error(r.error || "توقفت المعالجة؛ راجع النتائج المحفوظة");
        onSaved?.();
      },
      onError: (e) => toast.error(e.message),
    });
  }

  const footer = (
    <>
      <Button disabled={busy} onClick={submit}>{busy ? "جارٍ المعالجة…" : v.id ? "معالجة البطاقة" : "إنشاء بطاقة"}</Button>
      <Button variant="outline" disabled={busy} onClick={onClose}>{run ? "إغلاق" : "إلغاء"}</Button>
    </>
  );

  return (
    <FullScreenForm title={v.id ? "تعديل بطاقة توجيه" : "بطاقة توجيه جديدة"} subtitle="اسم البطاقة ومحتواها" onClose={() => { if (!busy) onClose(); }} footer={footer} sections={sec}>
      {context}
      <FormSection tone="title" icon={Type} title="اسم البطاقة" plain filled={!!v.title.trim()}>
        <TitleCombobox value={v.title} onChange={(t) => setV({ ...v, title: t })} options={cards.map((c) => c.title ?? "")} />
      </FormSection>
      <FormSection tone="do" icon={MessageSquareText} title="محتوى البطاقة" plain required filled={!!v.description.trim() || media.length > 0}>
        <Textarea aria-label="محتوى البطاقة" disabled={busy} rows={8} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} placeholder="اكتب محتوى البطاقة" />
        <GuidanceMediaEditor scope={s} label="محتوى البطاقة" value={media} onChange={(a) => setV((o) => ({ ...o, do_media: a }))} onBusy={setUploading} />
      </FormSection>
      {busy && !run && <p role="status" className="text-sm text-muted-foreground">جارٍ استلام البطاقة…</p>}
      {runs.error && busy && <p role="alert" className="text-sm text-destructive">تعذر تحديث تقدم المعالجة: {runs.error.message}</p>}
      {run && <CardProcessingResult run={run} />}
    </FullScreenForm>
  );
}

/** "Applies to" — required: pick items or explicitly choose general. */
export function AppliesTo({ items, value, onChange, general, onGeneral, hideLabel = false }: { items: { id: string; name: string }[]; value: string[]; onChange: (ids: string[]) => void; general: boolean; onGeneral: (g: boolean) => void; hideLabel?: boolean }) {
  const isGeneral = general && !value.length;
  return (
    <div className="space-y-2">
      {!hideLabel && <span className="text-sm font-medium">تسري على</span>}
      <MultiSelect options={items} value={value} onChange={(ids) => { onChange(ids); if (ids.length) onGeneral(false); }} placeholder="اختر المنتجات أو الخدمات" />
      <div className="flex items-center gap-3 text-xs text-muted-foreground"><span className="h-px flex-1 bg-border" />أو<span className="h-px flex-1 bg-border" /></div>
      <label className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2.5 text-sm transition-colors ${isGeneral ? "border-tone-scope bg-tone-scope/10 font-semibold text-foreground" : "border-field-border bg-field"}`}>
        <input type="checkbox" className="size-4 accent-tone-scope" checked={isGeneral} onChange={(e) => { onGeneral(e.target.checked); if (e.target.checked) onChange([]); }} />
        <Globe className="size-4 text-tone-scope" />عام (كل الخدمات والمنتجات)
      </label>
    </div>
  );
}
