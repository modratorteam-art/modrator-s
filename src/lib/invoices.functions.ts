import { createServerFn } from "@tanstack/react-start";
import { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import {
  DEFAULT_INVOICE_ELEMENTS,
  invoiceElementsSchema,
  invoiceSettingsInputSchema,
  resolveInvoiceSettings,
  isOwnInvoiceLogoPath,
} from "@/core/invoices/settings";
import { buildInvoicesPdf, type InvoiceOrder } from "./invoices-pdf.server";

type DB = SupabaseClient<Database>;
const wsInput = z.object({ workspaceId: z.string().uuid() });

async function loadInvoiceSettings(supabase: DB, workspaceId: string, userId: string) {
  const member = await supabase.rpc("is_workspace_member", { _ws: workspaceId, _user: userId });
  if (member.error || !member.data) throw new Error("لا تملك صلاحية الوصول لهذا الحساب");
  const [row, workspace] = await Promise.all([
    supabase
      .from("invoice_settings")
      .select("company_name,logo_path,support_phone,elements,updated_at,updated_by")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    supabase.from("workspaces").select("name").eq("id", workspaceId).single(),
  ]);
  if (row.error) throw new Error(row.error.message);
  if (workspace.error) throw new Error(workspace.error.message);
  const parsedElements = invoiceElementsSchema.safeParse(row.data?.elements);
  const settings = resolveInvoiceSettings(
    {
      company_name: row.data?.company_name ?? workspace.data.name,
      logo_path: row.data?.logo_path ?? null,
      support_phone: row.data?.support_phone ?? "",
      elements: parsedElements.success ? parsedElements.data : DEFAULT_INVOICE_ELEMENTS,
    },
    workspace.data.name,
  );
  if (settings.logo_path && isOwnInvoiceLogoPath(workspaceId, settings.logo_path)) {
    try {
      const signed = await supabase.storage
        .from("chat-media")
        .createSignedUrl(settings.logo_path, 3600);
      settings.logoSignedUrl = signed.error ? null : (signed.data?.signedUrl ?? null);
    } catch {
      settings.logoSignedUrl = null;
    }
  }
  return settings;
}

export const getInvoiceSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsInput)
  .handler(async ({ data, context }) =>
    loadInvoiceSettings(context.supabase, data.workspaceId, context.userId),
  );

export const saveInvoiceSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsInput.extend(invoiceSettingsInputSchema.shape))
  .handler(async ({ data, context }) => {
    const role = await context.supabase.rpc("has_workspace_role", {
      _ws: data.workspaceId,
      _user: context.userId,
      _roles: ["owner", "admin"],
    });
    if (role.error || !role.data) throw new Error("الحفظ متاح للمالك والمدير فقط");
    if (data.logo_path !== null && !isOwnInvoiceLogoPath(data.workspaceId, data.logo_path))
      throw new Error("مسار الشعار غير مصرح به لهذا الحساب");
    const result = await context.supabase
      .from("invoice_settings")
      .upsert(
        {
          workspace_id: data.workspaceId,
          company_name: data.company_name,
          logo_path: data.logo_path,
          support_phone: data.support_phone,
          elements: data.elements,
          updated_at: new Date().toISOString(),
          updated_by: context.userId,
        },
        { onConflict: "workspace_id" },
      )
      .select("workspace_id")
      .single();
    if (result.error) throw new Error(result.error.message);
    return result.data;
  });

function toBase64(bytes: Uint8Array): string {
  const chunks: string[] = [];
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, Math.min(index + chunkSize, bytes.length));
    chunks.push(String.fromCharCode(...chunk));
  }
  return btoa(chunks.join(""));
}

export const generateInvoicesPdf = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(wsInput.extend({ orderIds: z.array(z.string().uuid()).min(1).max(200) }))
  .handler(async ({ data, context }) => {
    const member = await context.supabase.rpc("is_workspace_member", {
      _ws: data.workspaceId,
      _user: context.userId,
    });
    if (member.error || !member.data) throw new Error("لا تملك صلاحية الوصول لهذا الحساب");
    const [ordersResult, settings] = await Promise.all([
      context.supabase
        .from("orders")
        .select(
          "*, customers(id,name,alternate_phone), order_items(id,item_name,quantity,unit_price,total_price,notes)",
        )
        .eq("workspace_id", data.workspaceId)
        .eq("system", "ecommerce")
        .in("id", data.orderIds),
      loadInvoiceSettings(context.supabase, data.workspaceId, context.userId),
    ]);
    if (ordersResult.error) throw new Error(ordersResult.error.message);
    const byId = new Map(ordersResult.data.map((order) => [order.id, order]));
    const orders: InvoiceOrder[] = data.orderIds.flatMap((id) => {
      const order = byId.get(id);
      return order
        ? [
            {
              ...order,
              order_items: order.order_items.map((item) => ({
                item_name: item.item_name,
                quantity: item.quantity,
              })),
            },
          ]
        : [];
    });
    if (orders.length === 0) throw new Error("لم يتم العثور على الطلبات المحددة");
    const printedAt = new Date().toISOString();
    const { loadInvoiceFonts } = await import("./invoice-fonts.server");
    const fonts = loadInvoiceFonts();
    let logoBytes: Uint8Array | null = null;
    if (settings.logo_path && isOwnInvoiceLogoPath(data.workspaceId, settings.logo_path)) {
      try {
        const logo = await context.supabase.storage.from("chat-media").download(settings.logo_path);
        if (!logo.error && logo.data) logoBytes = new Uint8Array(await logo.data.arrayBuffer());
      } catch {
        logoBytes = null;
      }
    }
    const pdf = await buildInvoicesPdf({ orders, settings, logoBytes, printedAt, fonts });
    const marked = await context.supabase.rpc("mark_orders_printed", {
      _workspace_id: data.workspaceId,
      _order_ids: orders.map((order) => order.id),
    });
    if (marked.error) throw new Error(marked.error.message);
    return {
      filename: `invoices-${printedAt.slice(0, 10)}.pdf`,
      base64: toBase64(pdf),
      updatedOrders: marked.data,
    };
  });
