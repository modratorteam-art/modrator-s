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
