import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { guidanceQuery, useDeleteGuidanceCard, useSetGuidanceCardActive, type CardDraft, type GuidanceCardRow } from "@/lib/guidance";
import { CardEditor, emptyCard as empty } from "@/components/app/guidance-card-editor";
import { CardProcessingResult } from "@/components/app/card-processing-result";
import { cardRunsQuery } from "@/lib/card-processing";
import { GuidanceMediaList } from "@/components/app/guidance-media-editor";
import { parseAttachments } from "@/core/media";
import { catalogListQuery } from "@/lib/catalog";
import { SYSTEMS } from "@/lib/systems";
import { Card } from "@/components/ui/card";
import { Check, X, Pencil, Trash2, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { FieldsTemplateButton } from "@/components/app/dynamic-fields";
import { LoadingState, ErrorState, EmptyState, PageHeader, Confirm } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/guidance")({
  head: () => ({
    meta: [
      { title: "بطاقات التوجيه — Modrator" },
      { name: "description", content: "وجّه الذكاء الاصطناعي ببطاقات بسيطة: الحالة، افعل، لا تفعل" },
      { property: "og:title", content: "بطاقات التوجيه — Modrator" },
      { property: "og:description", content: "وجّه الذكاء الاصطناعي ببطاقات بسيطة: الحالة، افعل، لا تفعل" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  validateSearch: (s: Record<string, unknown>): { cards?: string; withItem?: string } => ({
    ...(typeof s["cards"] === "string" && s["cards"] ? { cards: s["cards"] } : {}),
    ...(s["withItem"] ? { withItem: "1" } : {}),
  }),
  component: GuidancePage,
});


function GuidancePage() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(guidanceQuery(s));
  const items = useQuery(catalogListQuery(s));
  const runs = useQuery(cardRunsQuery(s));
  const del = useDeleteGuidanceCard(s);
  const setActive = useSetGuidanceCardActive(s);
  const { cards: filter, withItem } = Route.useSearch();
  const only = filter ? filter.split(",") : null;
  const shown = (data?.cards ?? []).filter((c) => !only || only.includes(c.id));
  const [edit, setEdit] = useState<CardDraft | null>(null);
  const canEdit = s.role === "owner" || s.role === "admin";
  const itemName = (id: string) => items.data?.find((x) => x.id === id)?.name ?? "—";
  const add = canEdit ? <Button size="sm" onClick={() => setEdit({ ...empty })}>بطاقة جديدة</Button> : undefined;

  return (
    <div dir="rtl">
      <PageHeader title="بطاقات التوجيه" subtitle={`عند حالة معينة، ماذا يفعل الذكاء الاصطناعي وماذا يتجنب`} action={<div className="flex gap-2"><FieldsTemplateButton scope="guidance" />{add}</div>} />
      {!canEdit && <p className="mb-4 text-sm text-muted-foreground">إضافة وتعديل البطاقات متاحة للمالك والمدير فقط.</p>}
      {edit && data && (
        <CardEditor key={edit.id ?? "new"} draft={edit} items={(items.data ?? []).map((i) => ({ id: i.id, name: i.name }))}
          cards={data.cards} onClose={() => setEdit(null)} />
      )}
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.cards.length ? (
        <EmptyState title="لا توجد بطاقات توجيه" hint="أضف بطاقة: اختر الحالة، ثم اكتب افعل ولا تفعل." action={add} />
      ) : (
        <div className="-mx-1 space-y-5 rounded-2xl bg-muted p-3 sm:mx-0 sm:p-4">
          {only && (
            <div className="space-y-1 rounded-xl bg-card p-4 text-sm">
              <div className="flex items-center justify-between">
                <span>البطاقات التي اعتمد عليها النظام في هذا الرد ({shown.length})</span>
                <Link to="/app/guidance" search={{}} className="text-link underline">عرض كل البطاقات</Link>
              </div>
              {withItem && <p className="font-semibold text-brand">تم استخدام بيانات المنتج/الخدمة أيضًا في هذا الرد.</p>}
            </div>
          )}
          {shown.map((c: GuidanceCardRow) => (
            <div key={c.id}>
            <GuidanceCardView key={c.id} c={c} canEdit={canEdit} itemName={itemName}
              toggling={setActive.isPending} deleting={del.isPending}
              onToggle={(on) => setActive.mutate({ id: c.id, active: on }, { onSuccess: () => toast.success(on ? "تم تفعيل البطاقة" : "تم إيقاف البطاقة"), onError: (e) => toast.error(e.message) })}
              onEdit={() => setEdit({ id: c.id, title: c.title, description: c.description, item_ids: c.item_ids, dont_text: c.dont_text, status: c.status === "active" ? "active" : "inactive", resolve_text: c.resolve_text, do_media: parseAttachments(c.do_media), dont_media: parseAttachments(c.dont_media) })}
              onDelete={() => del.mutate(c.id, { onSuccess: () => toast.success("تم حذف البطاقة نهائيًا"), onError: (e) => toast.error(e.message) })} />
            {(runs.data ?? []).some((r) => r.card_id === c.id) && <details className="px-5 py-3">
              <summary className="cursor-pointer text-sm font-medium">سجل معالجات البطاقة ({runs.data?.filter((r) => r.card_id === c.id).length})</summary>
              {(runs.data ?? []).filter((r) => r.card_id === c.id).map((r) => <CardProcessingResult key={r.id} run={r} />)}
            </details>}
            </div>
          ))}
        </div>
      )}
      {runs.error && <p role="alert" className="mt-3 text-sm text-destructive">تعذر تحميل سجل المعالجات: {runs.error.message}</p>}
    </div>
  );
}

function GuidanceCardView({ c, canEdit, itemName, toggling, deleting, onToggle, onEdit, onDelete }: {
  c: GuidanceCardRow; canEdit: boolean; itemName: (id: string) => string;
  toggling: boolean; deleting: boolean; onToggle: (on: boolean) => void; onEdit: () => void; onDelete: () => void;
}) {
  const active = c.status === "active";
  const [open, setOpen] = useState(false);
  const doMedia = parseAttachments(c.do_media), dontMedia = parseAttachments(c.dont_media);
  const title = c.title || "بدون عنوان";
  const scope = c.item_ids.length ? c.item_ids.map(itemName).join("، ") : "كل المنتجات والخدمات";
  return (
    <Card className={`overflow-hidden p-0 shadow-soft transition-opacity ${active ? "" : "opacity-60"}`}>
      <div className={`flex items-start justify-between gap-4 px-5 ${open ? "pt-5" : "py-5"}`}>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-start gap-3 text-start">
          <ChevronDown className={`mt-0.5 size-5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
          <div className="min-w-0">
          <h3 className="text-base font-bold leading-snug text-brand-deep">{title}</h3>
          <p className="mt-1.5 text-xs text-muted-foreground">تسري على: {scope}</p>
          </div>
        </button>
        {canEdit ? (
          <label className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            {active ? "نشطة" : "متوقفة"}
            <Switch checked={active} disabled={toggling} onCheckedChange={onToggle} aria-label="تفعيل البطاقة" />
          </label>
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">{active ? "نشطة" : "متوقفة"}</span>
        )}
      </div>

      {open && <>
      <div className="space-y-5 px-5 py-5">
        {(c.description || doMedia.length > 0) && <Rule tone="do" label="الرد" text={c.description} media={doMedia} />}
        {(c.dont_text || dontMedia.length > 0) && <Rule tone="dont" label="لا تفعل" text={c.dont_text} media={dontMedia} />}
      </div>

      {canEdit && (
        <div className="mx-5 flex items-center justify-end gap-1 border-t border-border/70 py-2">
          <Button size="sm" variant="ghost" className="gap-1.5 text-muted-foreground hover:text-foreground" onClick={onEdit}>
            <Pencil className="size-4" />تعديل
          </Button>
          <Confirm destructive confirmLabel="حذف نهائي" onConfirm={onDelete}
            title="حذف البطاقة نهائيًا؟" description="ستُحذف البطاقة ولن يستخدمها الرد الآلي بعد الآن. لا يمكن التراجع عن هذا."
            trigger={<Button size="sm" variant="ghost" className="gap-1.5 text-muted-foreground hover:text-destructive" disabled={deleting}><Trash2 className="size-4" />حذف</Button>} />
        </div>
      )}
      </>}
    </Card>
  );
}

function Rule({ tone, label, text, media }: { tone: "do" | "dont"; label: string; text: string | null; media: ReturnType<typeof parseAttachments> }) {
  const Icon = tone === "do" ? Check : X;
  return (
    <div className="flex gap-3">
      <span className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${tone === "do" ? "bg-aqua/15 text-brand" : "bg-destructive/10 text-destructive"}`}>
        <Icon className="size-3.5" strokeWidth={3} />
      </span>
      <div className="min-w-0 flex-1 space-y-2">
        <p className="text-xs font-semibold text-muted-foreground">{label}</p>
        {text && <p className="text-sm leading-relaxed text-foreground">{text}</p>}
        {media.length > 0 && <GuidanceMediaList value={media} />}
      </div>
    </div>
  );
}
