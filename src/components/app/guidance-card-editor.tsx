// Guidance card editor dialog — shared by the cards screen and the test chat ("تعديل" on a reply).
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { useSaveGuidanceCard, type CardDraft, type GuidanceCardRow } from "@/lib/guidance";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MultiSelect } from "@/components/app/multi-select";
import { Field } from "@/components/app/states";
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
    if (!v.description.trim()) { toast.error("الرد إلزامي"); return; }
    if (!v.title.trim()) { toast.error("عنوان البطاقة إلزامي"); return; }
    if (!v.item_ids.length && !general) { toast.error("حدد «تسري على»: منتجات معينة أو عام"); return; }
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto border-brand/40 bg-brand/5">
        <DialogHeader><DialogTitle>{v.id ? "تعديل بطاقة" : "بطاقة توجيه جديدة"}</DialogTitle></DialogHeader>
        <div className="space-y-3">{context}
        <div className="space-y-3 rounded-md border border-brand/30 bg-card p-4 shadow-sm [&_input]:border-brand/35 [&_input]:bg-background [&_select]:border-brand/35 [&_select]:bg-background [&_textarea]:border-brand/35 [&_textarea]:bg-background">
          <Fold on label="الرد (إلزامي)"><Field label="الرد (إلزامي)"><Textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} placeholder="اكتب الرد الصحيح" /><GuidanceMediaEditor scope={s} label="الرد" value={v.do_media ?? []} onChange={(a) => setV((p) => ({ ...p, do_media: a }))} onBusy={(b) => setMediaBusy((p) => ({ ...p, do: b }))} /></Field></Fold>
          <Fold on label="عنوان البطاقة (إلزامي)"><Field label="عنوان البطاقة (إلزامي — اختر من القائمة أو أضف جديدًا)"><TitleCombobox value={v.title} onChange={(t) => setV({ ...v, title: t })} options={[...cards.map((c) => c.title ?? ""), ...situations.map((x) => x.name)]} /></Field></Fold>
          <Fold on label="تسري على (إلزامي)"><AppliesTo items={items} value={v.item_ids} onChange={(ids) => setV({ ...v, item_ids: ids })} general={general} onGeneral={setGeneral} /></Fold>
          <Fold on label="لا تفعل"><Field label="لا تفعل (اختياري)"><Textarea rows={2} value={v.dont_text} onChange={(e) => setV({ ...v, dont_text: e.target.value })} /><GuidanceMediaEditor scope={s} label="لا تفعل" value={v.dont_media ?? []} onChange={(a) => setV((p) => ({ ...p, dont_media: a }))} onBusy={(b) => setMediaBusy((p) => ({ ...p, dont: b }))} /></Field></Fold>
          {cf.inputs}
        </div>
          {conflicts.length > 0 && (
            <div className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
              <p className="text-sm font-semibold">{confirmed ? "لا يمكن الحفظ — يوجد تعارض مؤكد" : "تحذير: تعارض محتمل، راجعه قبل الحفظ"}</p>
              {conflicts.map((c, i) => <p key={i} className="text-xs">• {c.reason} — البطاقة: «{describe(c.otherId)}»</p>)}
            </div>
          )}
          <div className="flex gap-2">
            {!conflicts.length || confirmed
              ? <Button disabled={busy} onClick={() => submit(false)}>{save.isPending ? "جارٍ الفحص…" : "حفظ"}</Button>
              : <Button disabled={busy} onClick={() => submit(true)}>حفظ رغم التحذير</Button>}
            <Button variant="ghost" onClick={onClose}>إلغاء</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** "Applies to" — required: pick items or explicitly choose general. Shared by guidance and learning cards. */
export function AppliesTo({ items, value, onChange, general, onGeneral }: { items: { id: string; name: string }[]; value: string[]; onChange: (ids: string[]) => void; general: boolean; onGeneral: (g: boolean) => void }) {
  return (
    <div className="space-y-1.5">
      <span className="text-sm font-medium">تسري على (إلزامي)</span>
      <MultiSelect options={items} value={value} onChange={(ids) => { onChange(ids); if (ids.length) onGeneral(false); }} placeholder="اختر المنتجات أو الخدمات" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={general && !value.length} onChange={(e) => { onGeneral(e.target.checked); if (e.target.checked) onChange([]); }} />عام (كل الخدمات والمنتجات)</label>
    </div>
  );
}

export function Fold({ on, label, children }: { on: boolean; label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  if (!on) return <>{children}</>;
  return (
    <div className="rounded-md border border-border">
      <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm font-medium hover:bg-muted/50">
        <span>{label}</span>
        <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="space-y-2 border-t p-3">{children}</div>}
    </div>
  );
}

