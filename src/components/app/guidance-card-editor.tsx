// Guidance card editor dialog — shared by the cards screen and the test chat ("تعديل" on a reply).
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { useSaveGuidanceCard, type CardDraft, type GuidanceCardRow } from "@/lib/guidance";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
    save.mutate({ ...v, resolve_text: v.resolve_text?.trim() || null, acknowledgeWarnings: ack }, {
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
      <DialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{v.id ? "تعديل بطاقة" : "بطاقة توجيه جديدة"}</DialogTitle></DialogHeader>
        <div className="space-y-4">{context}
          <Field label="عنوان البطاقة (الحالة التي تستدعي التصرف)"><TitleCombobox value={v.title} onChange={(t) => setV({ ...v, title: t })} options={[...cards.map((c) => c.title ?? ""), ...situations.map((x) => x.name)]} /></Field>
          <Field label="وصف البطاقة"><Textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} placeholder="ماذا يفعل الرد في هذه الحالة" /><GuidanceMediaEditor scope={s} label="الوصف" value={v.do_media ?? []} onChange={(a) => setV((p) => ({ ...p, do_media: a }))} onBusy={(b) => setMediaBusy((p) => ({ ...p, do: b }))} /></Field>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">تسري على</span>
            <MultiSelect options={items} value={v.item_ids} onChange={(ids) => setV({ ...v, item_ids: ids })} placeholder="عام (كل الخدمات والمنتجات)" />
            {v.item_ids.length > 0 && <button type="button" className="text-xs text-link underline" onClick={() => setV({ ...v, item_ids: [] })}>اجعلها عامة</button>}
          </div>
          <Field label="لا تفعل"><Textarea rows={3} value={v.dont_text} onChange={(e) => setV({ ...v, dont_text: e.target.value })} /><GuidanceMediaEditor scope={s} label="لا تفعل" value={v.dont_media ?? []} onChange={(a) => setV((p) => ({ ...p, dont_media: a }))} onBusy={(b) => setMediaBusy((p) => ({ ...p, dont: b }))} /></Field>
          <label className="flex items-center gap-2 text-sm font-medium"><Switch checked={v.status === "active"} onCheckedChange={(on) => setV({ ...v, status: on ? "active" : "inactive" })} aria-label="حالة البطاقة" />الحالة: {v.status === "active" ? "نشطة" : "غير نشطة"}</label>
          <Field label="فك التعارض (اختياري)"><Textarea rows={2} value={v.resolve_text ?? ""} onChange={(e) => setV({ ...v, resolve_text: e.target.value })} /></Field>
          {cf.inputs}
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
