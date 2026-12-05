import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireAdmin } from "@/lib/admin/admin.functions";
import { hashClientSecret, randomBase64Url, isSafeOAuthRedirectUri } from "@/lib/oauth-core";

const redirectList = z
  .array(z.string().min(1).max(2048))
  .min(1)
  .max(20)
  .refine(
    (values) => new Set(values).size === values.length && values.every(isSafeOAuthRedirectUri),
    "كل redirect URI يجب أن يكون HTTPS صالحاً وفريداً (يسمح بـHTTP على localhost فقط)",
  );

async function adminDb() {
  return (await import("@/integrations/supabase/client.server")).supabaseAdmin;
}

export const listOAuthClients = createServerFn({ method: "GET" })
  .middleware([requireAdmin])
  .handler(async () => {
    const db = await adminDb();
    const { data, error } = await db
      .from("oauth_clients")
      .select(
        "client_id,name,redirect_uris,allowed_scopes,is_active,client_secret_last4,created_at,updated_at",
      )
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error("تعذر تحميل تطبيقات OAuth");
    return data ?? [];
  });

export const createOAuthClient = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator(z.object({ name: z.string().trim().min(2).max(100), redirectUris: redirectList }))
  .handler(async ({ context, data }) => {
    const db = await adminDb();
    const clientId = `modrator_${randomBase64Url(18)}`;
    const clientSecret = randomBase64Url(36);
    const secretHash = await hashClientSecret(clientSecret);
    const { data: client, error } = await db
      .from("oauth_clients")
      .insert({
        client_id: clientId,
        client_secret_hash: secretHash,
        client_secret_last4: clientSecret.slice(-4),
        name: data.name,
        redirect_uris: data.redirectUris,
        allowed_scopes: ["user:profile"],
        is_active: true,
        created_by: context.userId,
        updated_by: context.userId,
      })
      .select(
        "client_id,name,redirect_uris,allowed_scopes,is_active,client_secret_last4,created_at,updated_at",
      )
      .single();
    if (error || !client) throw new Error("تعذر إنشاء تطبيق OAuth؛ تحقق من عدم تكرار البيانات");
    return { client, clientSecret };
  });

export const updateOAuthClientRedirectUris = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator(z.object({ clientId: z.string().min(8).max(200), redirectUris: redirectList }))
  .handler(async ({ context, data }) => {
    const db = await adminDb();
    const { data: row, error } = await db
      .from("oauth_clients")
      .update({ redirect_uris: data.redirectUris, updated_by: context.userId })
      .eq("client_id", data.clientId)
      .select("client_id")
      .maybeSingle();
    if (error || !row) throw new Error("تعذر تحديث عناوين العودة");
    return { ok: true };
  });

export const setOAuthClientActive = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator(z.object({ clientId: z.string().min(8).max(200), active: z.boolean() }))
  .handler(async ({ context, data }) => {
    const db = await adminDb();
    const { data: row, error } = await db
      .from("oauth_clients")
      .update({ is_active: data.active, updated_by: context.userId })
      .eq("client_id", data.clientId)
      .select("client_id")
      .maybeSingle();
    if (error || !row) throw new Error("تعذر تحديث حالة التطبيق");
    if (!data.active) {
      await db
        .from("oauth_issued_user_tokens")
        .update({ revoked_at: new Date().toISOString() })
        .eq("client_id", data.clientId)
        .is("revoked_at", null);
    }
    return { ok: true };
  });

export const rotateOAuthClientSecret = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator(z.object({ clientId: z.string().min(8).max(200) }))
  .handler(async ({ context, data }) => {
    const db = await adminDb();
    const clientSecret = randomBase64Url(36);
    const secretHash = await hashClientSecret(clientSecret);
    const { data: row, error } = await db
      .from("oauth_clients")
      .update({
        client_secret_hash: secretHash,
        client_secret_last4: clientSecret.slice(-4),
        updated_by: context.userId,
      })
      .eq("client_id", data.clientId)
      .select("client_id")
      .maybeSingle();
    if (error || !row) throw new Error("تعذر تدوير سر التطبيق");
    await db
      .from("oauth_issued_user_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("client_id", data.clientId)
      .is("revoked_at", null);
    return { clientSecret };
  });
