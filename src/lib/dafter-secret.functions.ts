import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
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

export const revealDafterSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { getOrGenerateDafterWebhookSecret } = await import("@/lib/dafter-config.server");
    return { secret: await getOrGenerateDafterWebhookSecret() };
  });

export const saveDafterSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ secret: z.string().regex(/^[0-9a-fA-F]{64}$/) }))
  .handler(async ({ context, data }) => {
    await requirePlatformAdmin(context.supabase);
    const { saveDafterWebhookSecret } = await import("@/lib/dafter-config.server");
    await saveDafterWebhookSecret(data.secret);
    return { ok: true };
  });

export const rotateDafterSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const secret = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
    const { saveDafterWebhookSecret } = await import("@/lib/dafter-config.server");
    await saveDafterWebhookSecret(secret);
    return { secret };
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
    return { clientId: id || null, secretSet: secret };
  });

export const saveDafterCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      clientId: z.string().trim().min(1).max(200),
      clientSecret: z.string().trim().min(16).max(2048),
    }),
  )
  .handler(async ({ context, data }) => {
    await requirePlatformAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { error } = await (supabaseAdmin as unknown as DafterCredentialsAdmin).rpc(
      "set_dafter_oauth_credentials",
      { p_client_id: data.clientId, p_client_secret: data.clientSecret },
    );
    if (error) throw new Error("تعذر حفظ بيانات الاعتماد");
    return { ok: true };
  });
