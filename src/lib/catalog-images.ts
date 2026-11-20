// Product pictures: upload into the private `chat-media` bucket under `<workspace_id>/catalog/`, store only the
// relative path, and resolve it to a short-lived link when shown. Legacy external URLs are shown as-is.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { catalogImagePath, isExternalImageUrl, isOwnCatalogPath, validateCatalogImage } from "@/core/catalog-image";

const BUCKET = "chat-media";

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("failed to fetch") || m.includes("network")) return "تعذر الاتصال بالإنترنت، تحقق من الشبكة وحاول مرة أخرى.";
  if (m.includes("row-level security") || m.includes("unauthorized") || m.includes("403") || m.includes("permission")) return "لا تملك صلاحية رفع الصور في هذه المساحة.";
  if (m.includes("exceeded") || m.includes("too large") || m.includes("413")) return "حجم الصورة أكبر من المسموح.";
  return `تعذر رفع الصورة: ${message}`;
}

/** Uploads a picture and returns its relative storage path (what gets saved in `image_url`). */
export async function uploadCatalogImage(workspaceId: string, file: File): Promise<string> {
  const bad = validateCatalogImage(file);
  if (bad) throw new Error(bad);
  const mime = file.type.split(";")[0]!.toLowerCase();
  const path = catalogImagePath(workspaceId, mime);
  let r;
  try { r = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime, upsert: false }); }
  catch (e) { throw new Error(friendly(e instanceof Error ? e.message : String(e))); }
  if (r.error) throw new Error(friendly(r.error.message));
  return path;
}

/** Best-effort cleanup of a picture this workspace owns; never throws. */
export async function removeCatalogImage(workspaceId: string, value: string | null | undefined) {
  if (!isOwnCatalogPath(workspaceId, value)) return;
  try { await supabase.storage.from(BUCKET).remove([value]); } catch { /* orphan file is harmless */ }
}

export const catalogImageUrlQuery = (value: string) =>
  queryOptions({
    queryKey: ["catalog-image", value],
    staleTime: 50 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      if (isExternalImageUrl(value)) return value.trim();
      const r = await supabase.storage.from(BUCKET).createSignedUrl(value, 60 * 60);
      if (r.error || !r.data) throw new Error(r.error?.message ?? "تعذر فتح الصورة");
      return r.data.signedUrl;
    },
  });
