import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useScope } from "@/lib/scope";
import { dafterMappingsKey, dafterMappingsQuery } from "@/lib/dafter-mappings";
import { backfillDafterOrders, saveDafterMapping } from "@/lib/dafter-mappings.functions";
import { Confirm, ErrorState, LoadingState } from "./states";

export function DafterProductMappings() {
  const scope = useScope();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [batch, setBatch] = useState("100");
  const query = useQuery(dafterMappingsQuery(scope.workspaceId, page, search));
  const canManage = scope.role === "owner" || scope.role === "admin";
  const backfill = useMutation({
    mutationFn: () => backfillDafterOrders({ data: { workspaceId: scope.workspaceId, limit: Number(batch) } }),
    onSuccess: ({ captured }) => toast.success(captured ? `جُهّزت ${captured} طلبات في قائمة الإرسال` : "لا توجد طلبات أخرى تحتاج التجهيز"),
    onError: (error) => toast.error(error.message),
  });
  const invalidate = () => queryClient.invalidateQueries({ queryKey: dafterMappingsKey(scope.workspaceId) });
  return <section className="space-y-4 border-t py-5" dir="rtl">
    <h2 className="font-bold">ربط المنتجات مع دفتر</h2>
    <Input aria-label="البحث في المنتجات" placeholder="البحث في المنتجات" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
    {query.isPending ? <LoadingState rows={2} /> : query.error ? <ErrorState error={query.error} /> : <>
      <div className="divide-y">
        {query.data.items.map((item) => {
          const rows = [{ id: null, name: item.name }, ...query.data.variants.filter((variant) => variant.item_id === item.id)];
          return rows.map((row) => {
            const mapping = query.data.mappings.find((entry) => entry.modrator_item_id === item.id && entry.modrator_variant_id === row.id);
            return <MappingRow key={`${item.id}:${row.id ?? "base"}:${mapping?.dafter_product_id ?? ""}:${mapping?.dafter_variant_id ?? ""}`} workspaceId={scope.workspaceId} itemId={item.id} variantId={row.id} name={row.id ? `${item.name} — ${row.name}` : item.name} productId={mapping?.dafter_product_id ?? ""} externalVariantId={mapping?.dafter_variant_id ?? ""} canManage={canManage} onSaved={invalidate} />;
          });
        })}
      </div>
      {!query.data.items.length && <p className="text-sm text-muted-foreground">لا توجد منتجات مطابقة.</p>}
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="icon" aria-label="الصفحة السابقة" disabled={!page} onClick={() => setPage(page - 1)}><ChevronRight /></Button>
        <span className="text-sm text-muted-foreground">{page + 1} / {Math.max(1, Math.ceil(query.data.total / 20))}</span>
        <Button variant="outline" size="icon" aria-label="الصفحة التالية" disabled={(page + 1) * 20 >= query.data.total} onClick={() => setPage(page + 1)}><ChevronLeft /></Button>
      </div>
    </>}
    {canManage && <div className="space-y-3 border-t pt-4">
      <h3 className="font-medium">تجهيز الطلبات القديمة</h3>
      <label className="flex flex-wrap items-center gap-3 text-sm">عدد الطلبات في الدفعة<Input className="w-24" type="number" min={1} max={500} value={batch} onChange={(event) => setBatch(event.target.value)} /></label>
      <Confirm title="تجهيز الطلبات القديمة للإرسال إلى دفتر؟" description="ستُضاف لقطة حالية للطلبات التي ليس لها أي حدث سابق فقط. لن تُعدّل اللقطات المحفوظة. ستُرسل الطلبات أثناء الصيانة التالية؛ تأكد من روابط المنتجات قبل التأكيد." confirmLabel="تجهيز الطلبات" trigger={<Button variant="outline" disabled={backfill.isPending || !Number.isInteger(Number(batch)) || Number(batch) < 1 || Number(batch) > 500}>{backfill.isPending ? "جارٍ التجهيز…" : "تجهيز دفعة من الطلبات القديمة"}</Button>} onConfirm={() => backfill.mutate()} />
    </div>}
  </section>;
}

function MappingRow({ workspaceId, itemId, variantId, name, productId, externalVariantId, canManage, onSaved }: { workspaceId: string; itemId: string; variantId: string | null; name: string; productId: string; externalVariantId: string; canManage: boolean; onSaved: () => Promise<unknown> }) {
  const [product, setProduct] = useState(productId);
  const [variant, setVariant] = useState(externalVariantId);
  const save = useMutation({
    mutationFn: (remove: boolean) => saveDafterMapping({ data: { workspaceId, itemId, variantId, productId: remove ? null : product.trim(), externalVariantId: remove ? null : variant.trim() || null } }),
    onSuccess: async () => { toast.success("حُفظ ربط المنتج"); await onSaved(); },
    onError: (error) => toast.error(error.message),
  });
  return <div className="grid min-w-0 gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
    <p className="break-words text-sm font-medium">{name}</p>
    <Input dir="ltr" aria-label={`معرّف منتج دفتر — ${name}`} placeholder="معرّف منتج دفتر" maxLength={200} value={product} disabled={!canManage || save.isPending} onChange={(event) => setProduct(event.target.value)} />
    <Input dir="ltr" aria-label={`معرّف صنف دفتر — ${name}`} placeholder="معرّف صنف دفتر (اختياري)" maxLength={200} value={variant} disabled={!canManage || save.isPending} onChange={(event) => setVariant(event.target.value)} />
    {canManage && <div className="flex gap-2">
      <Button size="icon" variant="outline" title="حفظ الربط" aria-label={`حفظ ربط ${name}`} disabled={save.isPending || !product.trim() || (product.trim() === productId && variant.trim() === externalVariantId)} onClick={() => save.mutate(false)}><Save className="size-4" /></Button>
      <Confirm title="إزالة ربط المنتج؟" description="لن تتغير لقطات الطلبات السابقة." trigger={<Button size="icon" variant="ghost" title="إزالة الربط" aria-label={`إزالة ربط ${name}`} disabled={save.isPending || !productId}><Trash2 className="size-4" /></Button>} onConfirm={() => save.mutate(true)} />
    </div>}
  </div>;
}