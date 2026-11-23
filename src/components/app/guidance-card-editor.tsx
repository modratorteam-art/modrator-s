// Guidance card editor (full screen) — shared by the cards screen and the test chat ("تعديل" on a reply).
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { useSaveGuidanceCard, type CardDraft, type GuidanceCardRow } from "@/lib/guidance";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { MultiSelect } from "@/components/app/multi-select";
import { FullScreenForm, FormSection, useFormSections } from "@/components/app/form-shell";
import { Type, MessageSquareText, Target, Ban, SlidersHorizontal, Globe } from "lucide-react";
import { GuidanceMediaEditor } from "@/components/app/guidance-media-editor";
import { useCustomFields } from "@/components/app/dynamic-fields";
import { TitleCombobox } from "@/components/app/title-combobox";

type Conflict = { level: "confirmed" | "possible"; otherId: string; reason: string };
export const emptyCard: CardDraft = { title: "", description: "", item_ids: [], dont_text: "", status: "active", resolve_text: null };


export function CardEditor({ draft, situations, items, cards, onClose, onSaved, context }: {
  draft: CardDraft; situations: { id: string; name: string }[]; items: { id: string; name: string }[]; cards: GuidanceCardRow[]; onClose: () => void; onSaved?: () => void; context?: ReactNode;
}) {
  const s = useScope();
  const save = useSaveGuidanceCard(s);
  const sec = useFormSections();
  const [v, setV] = useState<CardDraft>(draft);
  const [general, setGeneral] = useState(!!draft.id && !draft.item_ids.length);
  const cf = useCustomFields("guidance", draft.id);
  const [conflicts, setConflicts] = useState<Conflict[]>([]);
  const [mediaBusy, setMediaBusy] = useState({ do: false, dont: false });
  const busy = save.isPending || cf.busy || mediaBusy.do || mediaBusy.dont;
  const describe = (id: string) => {
    const o = cards.find((c) => c.id === id);
    return o ? (o.title || o.description || o.dont_text).slice(0, 60) : "بطاقة أخرى";
  };
  const confirmed = conflicts.some((c) => c.level === "confirmed");

  function submit(ack: boolean) {
    if (busy) return;
    if (!v.description.trim()) { sec.open("الرد"); toast.error("الرد إلزامي"); return; }
    if (!v.title.trim()) { sec.open("عنوان البطاقة"); toast.error("عنوان البطاقة إلزامي"); return; }
    if (!v.item_ids.length && !general) { sec.open("تسري على"); toast.error("حدد «تسري على»: منتجات معينة أو عام"); return; }
    save.mutate({ ...v, resolve_text: null, acknowledgeWarnings: ack }, {
      onSuccess: async (r) => {
        if (r.saved) {
          try { await cf.persist(r.id); } catch (e) { toast.error((e as Error).message); return; }
          toast.success("تم حفظ البطاقة"); onSaved?.(); onClose();
        }
        else setConflicts(r.conflicts as Conflict[]);
      },
      onError: (e) => toast.error(e.message),
    });
  }

  const footer = (
    <>
      {!conflicts.length || confirmed
        ? <Button disabled={busy} onClick={() => submit(false)}>{save.isPending ? "جارٍ الفحص…" : "حفظ البطاقة"}</Button>
        : <Button disabled={busy} onClick={() => submit(true)}>حفظ رغم التحذير</Button>}
      <Button variant="outline" onClick={onClose}>إلغاء</Button>
    </>
  );

  return (
    <FullScreenForm title={v.id ? "تعديل بطاقة توجيه" : "بطاقة توجيه جديدة"} subtitle="عند هذا الموقف: ماذا يقول الذكاء الاصطناعي، ولمن تسري، وماذا يتجنب" onClose={onClose} footer={footer} sections={sec}>
      {context}
      <FormSection tone="title" icon={Type} title="عنوان البطاقة" plain required filled={!!v.title.trim()}>
        <TitleCombobox value={v.title} onChange={(t) => setV({ ...v, title: t })} options={[...cards.map((c) => c.title ?? ""), ...situations.map((x) => x.name)]} />
      </FormSection>
      <FormSection tone="do" icon={MessageSquareText} title="الرد" required filled={!!v.description.trim()}>
        <Textarea aria-label="الرد" rows={5} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} placeholder="اكتب الرد الصحيح" />
        <GuidanceMediaEditor scope={s} label="الرد" value={v.do_media ?? []} onChange={(a) => setV((p) => ({ ...p, do_media: a }))} onBusy={(b) => setMediaBusy((p) => ({ ...p, do: b }))} />
      </FormSection>
      <FormSection tone="scope" icon={Target} title="تسري على" required filled={!!v.item_ids.length || general}>
        <AppliesTo hideLabel items={items} value={v.item_ids} onChange={(ids) => setV({ ...v, item_ids: ids })} general={general} onGeneral={setGeneral} />
      </FormSection>
      <FormSection tone="dont" icon={Ban} title="لا تفعل" optional filled={!!v.dont_text.trim()}>
        <Textarea aria-label="لا تفعل" rows={3} value={v.dont_text} onChange={(e) => setV({ ...v, dont_text: e.target.value })} placeholder="مثال: لا تعد العميل بموعد توصيل محدد" />
        <GuidanceMediaEditor scope={s} label="لا تفعل" value={v.dont_media ?? []} onChange={(a) => setV((p) => ({ ...p, dont_media: a }))} onBusy={(b) => setMediaBusy((p) => ({ ...p, dont: b }))} />
      </FormSection>
      {cf.inputs && <FormSection tone="extra" icon={SlidersHorizontal} title="خانات إضافية">{cf.inputs}</FormSection>}
      {conflicts.length > 0 && (
        <div className="space-y-1 rounded-xl border border-destructive/40 bg-destructive/5 p-4">
          <p className="text-sm font-semibold text-destructive">{confirmed ? "لا يمكن الحفظ — يوجد تعارض مؤكد" : "تحذير: تعارض محتمل، راجعه قبل الحفظ"}</p>
          {conflicts.map((c, i) => <p key={i} className="text-xs">• {c.reason} — البطاقة: «{describe(c.otherId)}»</p>)}
        </div>
      )}
    </FullScreenForm>
  );
}

/** "Applies to" — required: pick items or explicitly choose general. Shared by guidance and learning cards. */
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
