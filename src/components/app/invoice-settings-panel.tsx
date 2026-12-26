import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useScope } from "@/lib/scope";
import {
  invoiceSettingsQuery,
  removeInvoiceLogo,
  uploadInvoiceLogo,
  useSaveInvoiceSettings,
} from "@/lib/invoices";
import { DEFAULT_INVOICE_ELEMENTS, type InvoiceElements } from "@/core/invoices/settings";
import { InvoicePreview } from "./invoice-preview";
import { toast } from "sonner";
import { Upload, X } from "lucide-react";

const labels: Record<keyof InvoiceElements, string> = {
  logo: "الشعار", companyName: "اسم الشركة", orderNumber: "رقم الطلب", createdAt: "تاريخ الإنشاء",
  printedAt: "وقت الطباعة", customerName: "اسم العميل", customerPhone: "هاتف العميل",
  alternatePhone: "الهاتف البديل", shippingCity: "المدينة", shippingAddress: "العنوان",
  items: "المنتجات", subtotal: "الإجمالي الفرعي", shippingAmount: "الشحن", total: "الإجمالي",
  notes: "الملاحظات", supportPhone: "خدمة العملاء", status: "الحالة",
};

export function InvoiceSettingsPanel() {
  const s = useScope();
  const q = useQuery(invoiceSettingsQuery(s.workspaceId));
  const save = useSaveInvoiceSettings(s.workspaceId);
  const canEdit = s.role === "owner" || s.role === "admin";
  const inputRef = useRef<HTMLInputElement>(null);
  const [v, setV] = useState({ company_name: "", logo_path: null as string | null, logoSignedUrl: null as string | null, support_phone: "", elements: { ...DEFAULT_INVOICE_ELEMENTS } });
  useEffect(() => {
    if (q.data) setV({ company_name: q.data.company_name, logo_path: q.data.logo_path, logoSignedUrl: q.data.logoSignedUrl ?? null, support_phone: q.data.support_phone, elements: q.data.elements });
  }, [q.data]);
  const setFile = async (file: File) => {
    try {
      const path = await uploadInvoiceLogo(s.workspaceId, file);
      const old = v.logo_path;
      setV((current) => ({ ...current, logo_path: path, logoSignedUrl: URL.createObjectURL(file) }));
      if (old) await removeInvoiceLogo(s.workspaceId, old).catch(() => undefined);
      toast.success("تم رفع الشعار؛ احفظ الإعدادات لتثبيته");
    } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر رفع الشعار"); }
  };
  const remove = async () => {
    const old = v.logo_path;
    setV((current) => ({ ...current, logo_path: null, logoSignedUrl: null }));
    if (old) await removeInvoiceLogo(s.workspaceId, old).catch(() => undefined);
    toast.success("تمت إزالة الشعار");
  };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4">
        <Input value={v.company_name} disabled={!canEdit} onChange={(e) => setV({ ...v, company_name: e.target.value })} placeholder="اسم الشركة" />
        <Input value={v.support_phone} disabled={!canEdit} onChange={(e) => setV({ ...v, support_phone: e.target.value })} placeholder="رقم خدمة العملاء" />
        <div className="space-y-2">
          <p className="text-sm font-semibold">شعار الفاتورة</p>
          {v.logoSignedUrl ? <div className="flex items-center gap-3"><img src={v.logoSignedUrl} alt="معاينة الشعار" className="size-16 rounded border object-contain" /><Button type="button" size="sm" variant="outline" disabled={!canEdit} onClick={() => void remove()}><X className="size-4" />إزالة</Button></div> : <p className="text-xs text-muted-foreground">JPG أو PNG، بحد أقصى 2 ميجابايت</p>}
          {canEdit && <><input ref={inputRef} className="hidden" type="file" accept="image/jpeg,image/png" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void setFile(file); }} /><Button type="button" size="sm" variant="outline" onClick={() => inputRef.current?.click()}><Upload className="size-4" />رفع شعار</Button></>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(labels) as (keyof InvoiceElements)[]).map((k) => <label key={k} className="flex items-center justify-between gap-2 rounded border p-2 text-xs"><span>{labels[k]}</span><Switch checked={v.elements[k]} disabled={!canEdit} onCheckedChange={(checked) => setV({ ...v, elements: { ...v.elements, [k]: checked } })} /></label>)}
        </div>
        {canEdit && <Button disabled={save.isPending} onClick={() => save.mutate({ company_name: v.company_name, logo_path: v.logo_path, support_phone: v.support_phone, elements: v.elements }, { onSuccess: () => toast.success("تم حفظ إعدادات الفاتورة"), onError: (e) => toast.error(`فشل الحفظ: ${e.message}`) })}>حفظ الإعدادات</Button>}
      </div>
      <InvoicePreview settings={{ ...v, workspace_id: s.workspaceId, updated_at: null, updated_by: null }} />
    </div>
  );
}
