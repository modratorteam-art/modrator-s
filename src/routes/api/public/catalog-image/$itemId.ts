import { createFileRoute } from "@tanstack/react-router";
import { isExternalImageUrl, isOwnCatalogPath } from "@/core/catalog-image";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function imageContentType(path: string, blobType: string): string {
  const extension = path.toLowerCase().split(".").pop();
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "png") return "image/png";
  if (extension === "webp") return "image/webp";
  return blobType || "application/octet-stream";
}

export async function handleCatalogImage(request: Request, itemId: string): Promise<Response> {
  if (!uuidPattern.test(itemId)) return new Response("invalid item id", { status: 400 });

  const { data: row, error } = await supabaseAdmin
    .from("catalog_items")
    .select("id,workspace_id,image_url,image_urls,updated_at")
    .eq("id", itemId)
    .maybeSingle();
  if (error) return new Response("image unavailable", { status: 404 });
  if (!row) return new Response("image not found", { status: 404 });

  const cover = (row.image_urls?.[0] ?? row.image_url)?.trim() || "";
  if (!cover) return new Response("image not found", { status: 404 });
  if (isExternalImageUrl(cover)) return Response.redirect(cover, 302);
  if (!isOwnCatalogPath(row.workspace_id, cover))
    return new Response("image not found", { status: 404 });

  const { data: file, error: downloadError } = await supabaseAdmin.storage
    .from("chat-media")
    .download(cover);
  if (downloadError || !file) return new Response("image not found", { status: 404 });

  return new Response(file, {
    status: 200,
    headers: {
      "Content-Type": imageContentType(cover, file.type),
      "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export const Route = createFileRoute("/api/public/catalog-image/$itemId")({
  server: {
    handlers: { GET: ({ request, params }) => handleCatalogImage(request, params.itemId) },
  },
});
