import { oauthDb } from "@/lib/oauth-provider.server";
import { getDafterDeliveryCatalogUrl } from "@/lib/dafter-config.server";
import { dafterAccessTokenForUser } from "@/lib/dafter-client.server";
import { parseDafterDeliveryCatalogPage } from "@/core/integrations/dafter/delivery-catalog";

const PAGE_SIZE = 100;
const MAX_PAGES_PER_RUN = 20;
const MAX_RESPONSE_BYTES = 1_000_000;

type SyncResult = {
  complete: boolean;
  next_offset: number | null;
  already_complete?: boolean;
  governorates_seen?: number;
  zones_seen?: number;
};

export async function syncDafterDeliveryCatalogForWorkspace(
  workspaceId: string,
  userId: string,
): Promise<{ complete: boolean; pagesApplied: number; nextOffset: number | null }> {
  const db = await oauthDb();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const admin = db as any;
  const [
    { data: installation, error: installationError },
    { data: connection, error: connectionError },
  ] = await Promise.all([
    admin
      .from("dafter_workspace_installations")
      .select("id,status,initial_sync_offset,initial_sync_complete,user_id")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    db
      .from("oauth_connections")
      .select("status,scopes")
      .eq("user_id", userId)
      .eq("provider", "dafter")
      .maybeSingle(),
  ]);
  if (installationError || connectionError) throw new Error("تعذر التحقق من اتصال Dafter للمزامنة");
  if (
    !installation ||
    installation.user_id !== userId ||
    !["pending", "active"].includes(installation.status)
  ) {
    throw new Error("لا يوجد تثبيت Dafter صالح لهذه المساحة والمستخدم");
  }
  const scopes = (connection?.scopes ?? []) as string[];
  if (connection?.status !== "connected" || !scopes.includes("delivery_catalog:read")) {
    throw new Error("اتصال Dafter غير نشط أو لا يملك delivery_catalog:read");
  }
  if (installation.initial_sync_complete) {
    return { complete: true, pagesApplied: 0, nextOffset: null };
  }

  const url = getDafterDeliveryCatalogUrl();
  const token = await dafterAccessTokenForUser(userId);
  let offset = Number(installation.initial_sync_offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("مؤشر مزامنة Dafter غير صالح");
  let pagesApplied = 0;
  let complete = false;

  for (let pagesFetched = 0; pagesFetched < MAX_PAGES_PER_RUN; pagesFetched++) {
    const pageUrl = new URL(url);
    pageUrl.searchParams.set("limit", String(PAGE_SIZE));
    pageUrl.searchParams.set("offset", String(offset));
    let response: Response;
    try {
      response = await fetch(pageUrl, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error("تعذر الاتصال بواجهة كتالوج Dafter؛ يمكن استئناف المزامنة لاحقاً");
    }
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_RESPONSE_BYTES)
      throw new Error("استجابة كتالوج Dafter أكبر من الحد المسموح");
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
      throw new Error("استجابة كتالوج Dafter أكبر من الحد المسموح");
    }
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error("أعادت واجهة Dafter استجابة غير صالحة");
    }
    if (response.status === 409) {
      const code =
        payload && typeof payload === "object"
          ? (payload as Record<string, unknown>)["code"]
          : null;
      if (code === "governorate_mapping_incomplete") {
        throw new Error(
          "أوقف Dafter المزامنة لوجود مناطق غير مربوطة بمحافظة؛ يلزم اعتماد التعيين في Dafter أولاً",
        );
      }
    }
    if (!response.ok) throw new Error(`فشلت مزامنة Dafter (HTTP ${response.status})`);

    let page;
    try {
      page = parseDafterDeliveryCatalogPage(payload);
    } catch {
      throw new Error("استجابة صفحة كتالوج Dafter لا تطابق العقد أو تحتوي بيانات غير صالحة");
    }
    const expectedNextOffset = offset + page.delivery_zones.length;
    if (
      page.offset !== offset ||
      page.limit !== PAGE_SIZE ||
      (page.next_offset !== null && page.next_offset !== expectedNextOffset) ||
      (page.next_offset === null && expectedNextOffset < page.total_delivery_zones)
    ) {
      throw new Error("مؤشر صفحات Dafter غير متسق؛ أوقفت المزامنة دون حفظ هذه الصفحة");
    }
    const result = await admin.rpc("apply_dafter_delivery_catalog_snapshot_page", {
      p_workspace_id: workspaceId,
      p_installation_id: installation.id,
      p_offset: offset,
      p_next_offset: page.next_offset,
      p_governorates: page.governorates,
      p_delivery_zones: page.delivery_zones,
    });
    if (result.error) {
      if (result.error.code === "40001")
        throw new Error("تغير مؤشر المزامنة بالتزامن؛ أعد المحاولة لاستكمالها بأمان");
      throw new Error("تعذر حفظ صفحة Dafter ذرياً؛ لم تُعتمد الصفحة ويمكن إعادة المحاولة");
    }
    const progress = result.data as SyncResult | null;
    if (!progress || typeof progress.complete !== "boolean")
      throw new Error("استجابة حفظ صفحة Dafter غير صالحة");
    pagesApplied++;
    if (progress.complete) {
      complete = true;
      offset = 0;
      break;
    }
    if (
      !Number.isSafeInteger(progress.next_offset) ||
      progress.next_offset === null ||
      progress.next_offset <= offset
    ) {
      throw new Error("لم تُرجع عملية حفظ الصفحة مؤشراً صالحاً للمتابعة");
    }
    offset = progress.next_offset;
  }
  return { complete, pagesApplied, nextOffset: complete ? null : offset };
}
