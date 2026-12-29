import { isExternalImageUrl, isOwnCatalogPath } from "@/core/catalog-image";
import { hasDafterProductWriteScope } from "@/core/integrations/dafter/scopes";
import { dafterAccessTokenForUser } from "@/lib/dafter-client.server";
import { DAFTER_DEFAULT_ORIGIN, getDafterConfig } from "@/lib/dafter-config.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type ProductSyncDb = SupabaseClient<Database>;

const MAX_ATTEMPTS = 8;
const FATAL_HTTP_STATUSES = new Set([400, 401, 403, 404, 422]);
const MISSING_PUBLIC_IMAGE_URL_ERROR =
  "تعذر تكوين رابط عام لصورة المنتج؛ تحقق من ضبط MODRATOR_PUBLIC_BASE_URL أو public_base_url";
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type DafterProductOutboxEvent = {
  id: string;
  workspace_id: string;
  item_id: string;
  event_type: "product.created" | "product.updated";
  payload: {
    modrator_product_id: string;
    name?: string | null;
    cover_image?: string | null;
    purchase_price?: number | string | null;
    occurred_at: string;
  };
  installation_id: string | null;
  idempotency_key: string;
  attempts: number;
};

export type DafterProductPayload = {
  event: "product.created" | "product.updated";
  modrator_product_id: string;
  name?: string;
  image_url?: string;
  purchase_price?: number;
  occurred_at: string;
  idempotency_key: string;
  installation_id: string;
};

function retryDelaySeconds(attempts: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, Math.min(7, attempts - 1)));
}

function validHttpsOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      (url.pathname !== "/" && url.pathname !== "")
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function getDafterProductsOutboundUrl(): string {
  const configured = process.env["DAFTER_OUTBOUND_URL"]?.trim();
  let url: URL;
  try {
    url = new URL(
      "/api/public/integrations/modrator/products",
      configured || DAFTER_DEFAULT_ORIGIN,
    );
  } catch {
    throw new Error("عنوان استقبال منتجات Dafter غير صالح");
  }
  if (
    url.protocol !== "https:" ||
    url.pathname !== "/api/public/integrations/modrator/products" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /^(localhost|127\.|\[|10\.|192\.168\.|169\.254\.)/i.test(url.hostname)
  )
    throw new Error("عنوان استقبال منتجات Dafter غير آمن");
  return url.toString();
}

async function resolvePublicBaseOrigin(): Promise<string | null> {
  const envValue = process.env["MODRATOR_PUBLIC_BASE_URL"]?.trim() ?? "";
  const fromEnv = validHttpsOrigin(envValue);
  if (fromEnv) return fromEnv;
  if (envValue) console.error("Dafter public base URL env value is invalid");
  try {
    const config = await getDafterConfig();
    const fromConfig = validHttpsOrigin(
      config?.redirectUri ? new URL(config.redirectUri).origin : "",
    );
    if (fromConfig) return fromConfig;
    if (config?.redirectUri) console.error("Dafter public base URL redirect URI is invalid");
  } catch {
    console.error("Dafter public base URL config lookup failed");
  }
  try {
    const { data, error } = await supabaseAdmin
      .from("meta_settings" as never)
      .select("public_base_url")
      .eq("id", 1)
      .maybeSingle();
    if (error)
      console.error("Dafter public base URL meta_settings read failed", error.code ?? "unknown");
    const metaValue =
      (data as { public_base_url?: string | null } | null)?.public_base_url?.trim() ?? "";
    const fromMeta = validHttpsOrigin(metaValue);
    if (fromMeta) return fromMeta;
    if (metaValue) console.error("Dafter public base URL meta_settings value is invalid");
  } catch {
    console.error("Dafter public base URL meta_settings read failed");
  }
  try {
    const { data, error } = await supabaseAdmin.rpc("get_dafter_oauth_config");
    if (error) {
      console.error("Dafter public base URL Vault read failed", error.code ?? "unknown");
      return null;
    }
    const row = Array.isArray(data) ? data[0] : data;
    const vaultValue =
      row &&
      typeof row === "object" &&
      "public_base_url" in row &&
      typeof row.public_base_url === "string"
        ? row.public_base_url.trim()
        : "";
    const fromVault = validHttpsOrigin(vaultValue);
    if (fromVault) return fromVault;
    if (vaultValue) console.error("Dafter public base URL Vault value is invalid");
  } catch {
    console.error("Dafter public base URL Vault read failed");
  }
  return null;
}

export function resolveProductCoverImageUrl(
  itemId: string,
  coverImage: string | null | undefined,
  publicBaseOrigin: string | null | undefined,
): string | undefined {
  const cover = coverImage?.trim() ?? "";
  if (!cover) return undefined;
  if (isExternalImageUrl(cover)) return cover;
  const publicOrigin = publicBaseOrigin?.trim() ?? "";
  if (!uuidPattern.test(itemId) || !publicOrigin) return undefined;
  const origin = validHttpsOrigin(publicOrigin);
  if (!origin || !isOwnCatalogPath(cover.split("/catalog/")[0] ?? "", cover)) {
    // Ownership is enforced by the public route; this check only prevents non-catalog values here.
    if (!cover.includes("/catalog/") || cover.includes("..")) return undefined;
  }
  return new URL(`/api/public/catalog-image/${itemId}`, origin).toString();
}

function money(value: number | string | null | undefined): number | undefined {
  if (value == null || value === "") return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error("تكلفة شراء المنتج غير صالحة");
  return parsed;
}

export function buildDafterProductPayload(
  event: DafterProductOutboxEvent,
  installationId: string,
  publicBaseOrigin: string | null | undefined,
): DafterProductPayload {
  const name =
    typeof event.payload.name === "string" ? event.payload.name.trim().slice(0, 300) : "";
  if (event.event_type === "product.created" && !name)
    throw new Error("اسم المنتج مطلوب لإنشاء المنتج في Dafter");
  const payload: DafterProductPayload = {
    event: event.event_type,
    modrator_product_id: event.payload.modrator_product_id,
    occurred_at: new Date(event.payload.occurred_at).toISOString(),
    idempotency_key: event.idempotency_key,
    installation_id: installationId,
  };
  if (name) payload.name = name;
  const imageUrl = resolveProductCoverImageUrl(
    event.item_id,
    event.payload.cover_image,
    publicBaseOrigin,
  );
  if (event.payload.cover_image?.trim() && !imageUrl) {
    throw new Error(MISSING_PUBLIC_IMAGE_URL_ERROR);
  }
  if (imageUrl) payload.image_url = imageUrl;
  const purchasePrice = money(event.payload.purchase_price);
  if (purchasePrice !== undefined) payload.purchase_price = purchasePrice;
  return payload;
}

async function sendProductEvent(event: DafterProductOutboxEvent, db: ProductSyncDb): Promise<void> {
  let responseStatus: number | null = null;
  try {
    const installationQuery = db
      .from("dafter_workspace_installations")
      .select("id,user_id,status")
      .eq("workspace_id", event.workspace_id)
      .eq("status", "active");
    const { data: installation, error: installationError } = event.installation_id
      ? await installationQuery.eq("id", event.installation_id).maybeSingle()
      : await installationQuery.maybeSingle();
    if (installationError || !installation?.user_id)
      throw new Error("ربط Dafter لهذه المساحة غير نشط");

    const { data: connection, error: connectionError } = await db
      .from("oauth_connections")
      .select("status,scopes")
      .eq("user_id", installation.user_id)
      .eq("provider", "dafter")
      .maybeSingle();
    if (connectionError || connection?.status !== "connected")
      throw new Error("اتصال Dafter لصاحب التثبيت غير نشط");
    if (!hasDafterProductWriteScope(connection.scopes))
      throw new Error("اتصال Dafter يحتاج إعادة الربط بصلاحية products:write");

    const publicBaseOrigin = await resolvePublicBaseOrigin();
    const payload = buildDafterProductPayload(event, installation.id, publicBaseOrigin);
    const accessToken = await dafterAccessTokenForUser(installation.user_id);
    const response = await fetch(getDafterProductsOutboundUrl(), {
      method: "POST",
      redirect: "error",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
        "x-dafter-installation-id": installation.id,
        "Idempotency-Key": event.idempotency_key,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15_000),
    });
    responseStatus = response.status;
    if (!response.ok) throw new Error(`رفض Dafter مزامنة المنتج (${response.status})`);
    const settled = await db.rpc("settle_dafter_product_outbox_event", {
      p_event_id: event.id,
      p_status: "sent",
      p_error: null,
      p_response_status: responseStatus,
      p_backoff_seconds: 0,
    });
    if (settled.error || settled.data !== true) throw new Error("تعذر تثبيت نجاح مزامنة المنتج");
  } catch (error) {
    const message = error instanceof Error ? error.message : "فشل إرسال المنتج إلى Dafter";
    const missingPublicImageUrl = message === MISSING_PUBLIC_IMAGE_URL_ERROR;
    const deadLetter =
      !missingPublicImageUrl &&
      (FATAL_HTTP_STATUSES.has(responseStatus ?? -1) ||
        event.attempts >= MAX_ATTEMPTS ||
        message.includes("products:write"));
    const settled = await db.rpc("settle_dafter_product_outbox_event", {
      p_event_id: event.id,
      p_status: deadLetter ? "dead_letter" : "failed",
      p_error: message,
      p_response_status: responseStatus,
      p_backoff_seconds: deadLetter ? 0 : retryDelaySeconds(event.attempts),
    });
    if (settled.error || settled.data !== true)
      console.error("Dafter product outbox settlement failed", settled.error?.code ?? "unknown");
    throw error;
  }
}

export async function processDafterProductOutboxBatch(
  db: ProductSyncDb = supabaseAdmin,
  limit = 25,
): Promise<{ claimed: number; sent: number; failed: number }> {
  const claim = await db.rpc("claim_dafter_product_outbox_batch", {
    p_limit: Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 25,
    p_lock_seconds: 120,
  });
  if (claim.error) throw new Error("تعذر حجز أحداث منتجات Dafter من قائمة الانتظار");
  const events = (claim.data ?? []) as DafterProductOutboxEvent[];
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < events.length; i += 5) {
    const results = await Promise.allSettled(
      events.slice(i, i + 5).map((event) => sendProductEvent(event, db)),
    );
    for (const result of results) {
      if (result.status === "fulfilled") sent++;
      else failed++;
    }
  }
  return { claimed: events.length, sent, failed };
}
