import { useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { useSaveItem, type CatalogItem, type ItemStatus } from "@/lib/catalog";
import { SYSTEMS } from "@/lib/systems";
import { ITEM_STATUS } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "./states";
import { useCustomFields } from "./dynamic-fields";
import { CatalogImagesField } from "./catalog-image";
import { removeCatalogImage } from "@/lib/catalog-images";
import { droppedImages, itemImages, normalizeImageList } from "@/core/catalog-image";

/** Create or edit a catalog item (service or product) in the active system. */
export function ItemFormDialog({ trigger, item, onSaved }: { trigger: ReactNode; item?: CatalogItem; onSaved?: () => void }) {
  const s = useScope();
  const t = SYSTEMS[s.system].terms;
  const isShop = s.system === "ecommerce";
  const save = useSaveItem(s);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const init = () => ({
    name: item?.name ?? "",
    summary: item?.summary ?? "",
    description: item?.description ?? "",
    price: item?.price != null ? String(item.price) : "",
    cost_price: item?.cost_price != null ? String(item.cost_price) : "",
    currency: item?.currency ?? "EGP",
    image_urls: item ? itemImages(item) : ([] as string[]),
    status: (item?.status ?? "draft") as ItemStatus,
  });
  const [v, setV] = useState(init);
  const cf = useCustomFields("item", item?.id);
  const [uploading, setUploading] = useState(false);
  const saved = item ? itemImages(item) : [];
  // Pictures uploaded in this dialog but never saved are deleted when removed or when the dialog closes.
  const discardUnsaved = (paths: string[]) => paths.filter((p) => !saved.includes(p)).forEach((p) => void removeCatalogImage(s.workspaceId, p));

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && uploading) return; if (!o) discardUnsaved(v.image_urls); setOpen(o); if (o) { setV(init()); cf.reset(); } }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent dir="rtl" className="max-h-[90vh] overflow-y-auto">
        <DialogHeader><DialogTitle>{item ? `تعديل ${t.item}` : `${t.item} جديد`}</DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          if (uploading) { toast.error("انتظر حتى يكتمل رفع الصور"); return; }
          const price = v.price.trim() === "" ? null : Number(v.price);
          if (price != null && Number.isNaN(price)) { toast.error("السعر غير صالح"); return; }
          const cost_price = v.cost_price.trim() === "" ? null : Number(v.cost_price);
          if (cost_price != null && (!Number.isFinite(cost_price) || cost_price < 0)) { toast.error("سعر التكلفة غير صالح"); return; }
          save.mutate({
            ...(item ? { id: item.id } : {}),
            input: {
              name: v.name.trim(), summary: v.summary || null, description: v.description || null,
              price, ...(isShop ? { cost_price } : {}), currency: v.currency || "EGP", ...(isShop ? { image_urls: normalizeImageList(v.image_urls) } : {}), status: v.status,
            },
          }, {
            onSuccess: async (row) => {
              if (isShop && row) droppedImages(saved, itemImages(row)).forEach((p) => void removeCatalogImage(s.workspaceId, p));
              try { if (row) await cf.persist(row.id); } catch (er) { toast.error(`فشل حفظ الخانات: ${(er as Error).message}`); return; }
              toast.success("تم الحفظ");
              setOpen(false);
              onSaved?.();
              if (!item && row) navigate({ to: "/app/catalog/$id", params: { id: row.id } });
            },
            onError: (er) => toast.error(`فشل الحفظ: ${er.message}`),
          });
        }}>
          <Field label="الاسم"><Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="وصف مختصر"><Input value={v.summary} onChange={(e) => setV({ ...v, summary: e.target.value })} /></Field>
          <Field label="الوصف التفصيلي"><Textarea value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="السعر"><Input dir="ltr" inputMode="decimal" value={v.price} onChange={(e) => setV({ ...v, price: e.target.value })} /></Field>
            <Field label="العملة"><Input dir="ltr" value={v.currency} onChange={(e) => setV({ ...v, currency: e.target.value.toUpperCase() })} /></Field>
          </div>
          {isShop && <Field label="سعر التكلفة (اختياري)"><Input dir="ltr" inputMode="decimal" value={v.cost_price} onChange={(e) => setV({ ...v, cost_price: e.target.value })} /></Field>}
          {isShop && (
            <p className="text-xs text-muted-foreground -mt-2">
              لو المنتج له أكثر من سعر (مثلاً جملة وقطاعي): اترك السعر فاضي وأضف كل سعر كمتغير من قسم «المتغيرات» في صفحة المنتج (مثل «جملة» و«بالقطعة»).
            </p>
          )}
          {isShop && (
            <Field label="صور المنتج (اختياري) — الأولى هي الرئيسية">
              <CatalogImagesField workspaceId={s.workspaceId} value={v.image_urls} onBusyChange={setUploading}
                onRemove={(p) => discardUnsaved([p])}
                onChange={(next) => setV((cur) => ({ ...cur, image_urls: typeof next === "function" ? next(cur.image_urls) : next }))} />
            </Field>
          )}
          <Field label="الحالة">
            <Select value={v.status} onValueChange={(x) => setV({ ...v, status: x as ItemStatus })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{(["draft", "active", "archived"] as const).map((k) => <SelectItem key={k} value={k}>{ITEM_STATUS[k]}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          {cf.inputs}
          <Button type="submit" className="w-full" disabled={save.isPending || cf.busy || uploading || !v.name.trim()}>
            {uploading ? "انتظر اكتمال رفع الصور…" : save.isPending ? "جارٍ الحفظ…" : "حفظ"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
