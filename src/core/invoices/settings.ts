import { z } from "zod";

export const INVOICE_ELEMENT_KEYS = [
  "logo",
  "companyName",
  "orderNumber",
  "createdAt",
  "printedAt",
  "customerName",
  "customerPhone",
  "alternatePhone",
  "shippingCity",
  "shippingAddress",
  "items",
  "subtotal",
  "shippingAmount",
  "total",
  "notes",
  "supportPhone",
  "status",
] as const;
export const invoiceElementsSchema = z.object(
  Object.fromEntries(INVOICE_ELEMENT_KEYS.map((key) => [key, z.boolean()])) as Record<
    (typeof INVOICE_ELEMENT_KEYS)[number],
    z.ZodBoolean
  >,
);
export const invoiceSettingsInputSchema = z.object({
  company_name: z.string().trim().max(200),
  logo_path: z.string().nullable(),
  support_phone: z.string().trim().max(80),
  elements: invoiceElementsSchema,
});
export type InvoiceElements = z.infer<typeof invoiceElementsSchema>;
export type InvoiceSettingsInput = z.infer<typeof invoiceSettingsInputSchema>;
export type InvoiceSettings = InvoiceSettingsInput & {
  workspace_id: string | null;
  updated_at: string | null;
  updated_by: string | null;
  logoSignedUrl?: string | null;
};
export const DEFAULT_INVOICE_ELEMENTS: InvoiceElements = {
  logo: true,
  companyName: true,
  orderNumber: true,
  createdAt: true,
  printedAt: true,
  customerName: true,
  customerPhone: true,
  alternatePhone: true,
  shippingCity: true,
  shippingAddress: true,
  items: true,
  subtotal: true,
  shippingAmount: true,
  total: true,
  notes: true,
  supportPhone: true,
  status: false,
};
export const INVOICE_LOGO_MIMES = ["image/jpeg", "image/png"] as const;
export const MAX_INVOICE_LOGO_BYTES = 2 * 1024 * 1024;
export function resolveInvoiceSettings(
  row: Partial<InvoiceSettingsInput> | null | undefined,
  workspaceName: string,
): InvoiceSettings {
  return {
    workspace_id: null,
    updated_at: null,
    updated_by: null,
    company_name: row?.company_name?.trim() || workspaceName,
    logo_path: row?.logo_path ?? null,
    support_phone: row?.support_phone ?? "",
    elements: { ...DEFAULT_INVOICE_ELEMENTS, ...(row?.elements ?? {}) },
  };
}
export function invoiceLogoPath(
  workspaceId: string,
  mime: string,
  id = crypto.randomUUID(),
): string {
  const ext =
    mime === "image/png"
      ? "png"
      : mime === "image/jpeg"
        ? "jpg"
        : (() => {
            throw new Error("صيغة الشعار غير مدعومة");
          })();
  return `${workspaceId}/invoice/${id}.${ext}`;
}
export function isOwnInvoiceLogoPath(
  workspaceId: string,
  path: string | null | undefined,
): boolean {
  return (
    typeof path === "string" &&
    path.startsWith(`${workspaceId}/invoice/`) &&
    !path.includes("..") &&
    !path.includes("\0")
  );
}
export function validateInvoiceLogo(file: { type: string; size: number }): void {
  if (!(INVOICE_LOGO_MIMES as readonly string[]).includes(file.type))
    throw new Error("الشعار يجب أن يكون JPG أو PNG");
  if (file.size > MAX_INVOICE_LOGO_BYTES) throw new Error("حجم الشعار يجب ألا يتجاوز 2 MB");
}
