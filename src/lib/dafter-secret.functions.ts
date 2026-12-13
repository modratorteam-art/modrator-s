import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

type PlatformAdminDb = {
  rpc: (name: "is_platform_admin") => PromiseLike<{ data: boolean | null; error: unknown | null }>;
};

async function requirePlatformAdmin(db: unknown) {
  const result = await (db as PlatformAdminDb).rpc("is_platform_admin");
  if (result.error || !result.data) throw new Error("هذه العملية متاحة لمدير المنصة فقط");
}

export const getDafterSecretStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { getDafterWebhookSecretStatus } = await import("@/lib/dafter-config.server");
    return getDafterWebhookSecretStatus();
  });

type DafterCredentialsAdmin = {
  rpc: (
    name: string,
    args?: Record<string, string>,
  ) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
};

export const getDafterCredentialsStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await (supabaseAdmin as unknown as DafterCredentialsAdmin).rpc(
      "get_dafter_oauth_config",
    );
    if (error) throw new Error("تعذر قراءة حالة بيانات الاعتماد");
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
    const id = typeof row?.["client_id"] === "string" ? (row["client_id"] as string) : "";
    const secret = typeof row?.["client_secret"] === "string" && !!row["client_secret"];
    return { configured: !!id && secret };
  });

