import { queryOptions, useMutation, useQueryClient } from "@tanstack/react-query";
import { getInvoiceSettings, saveInvoiceSettings, generateInvoicesPdf } from "./invoices.functions";
import type { InvoiceSettingsInput } from "@/core/invoices/settings";
import { invoiceLogoPath, isOwnInvoiceLogoPath, validateInvoiceLogo } from "@/core/invoices/settings";
import { supabase } from "@/integrations/supabase/client";
import type { Scope } from "./scope";

const BUCKET = "chat-media";

export const invoiceSettingsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: ["invoice-settings", workspaceId],
    queryFn: () => getInvoiceSettings({ data: { workspaceId } }),
  });

export function useSaveInvoiceSettings(workspaceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: InvoiceSettingsInput) =>
      saveInvoiceSettings({ data: { workspaceId, ...input } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["invoice-settings", workspaceId] }),
  });
}

export async function uploadInvoiceLogo(workspaceId: string, file: File): Promise<string> {
  validateInvoiceLogo(file);
  const mime = file.type.split(";")[0]!.toLowerCase();
  const path = invoiceLogoPath(workspaceId, mime);
  const result = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: mime,
    upsert: false,
  });
  if (result.error) throw new Error(`تعذر رفع الشعار: ${result.error.message}`);
  return path;
}

export async function removeInvoiceLogo(workspaceId: string, path: string | null | undefined) {
  if (typeof path !== "string" || !isOwnInvoiceLogoPath(workspaceId, path)) return;
  const result = await supabase.storage.from(BUCKET).remove([path]);
  if (result.error) throw new Error(`تعذر إزالة الشعار: ${result.error.message}`);
}

export function useGenerateInvoicesPdf(scope: Scope) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orderIds: string[]) => {
      const result = await generateInvoicesPdf({
        data: { workspaceId: scope.workspaceId, orderIds },
      });
      const bytes = Uint8Array.from(atob(result.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = result.filename;
      a.click();
      URL.revokeObjectURL(url);
      return result;
    },
    onSuccess: () =>
      qc.invalidateQueries({ queryKey: ["orders", scope.workspaceId, scope.system, scope.role] }),
  });
}
