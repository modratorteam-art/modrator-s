// Browser-side chat media: upload into the private `chat-media` bucket and read short-lived links.
import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { kindOf, MAX_MEDIA_BYTES, type Attachment } from "@/core/media";

const BUCKET = "chat-media";

export async function uploadChatMedia(workspaceId: string, conversationId: string, file: Blob): Promise<Attachment> {
  const mime = (file.type || "application/octet-stream").split(";")[0] ?? "application/octet-stream";
  const kind = kindOf(mime);
  if (!kind) throw new Error("نوع الملف غير مدعوم (صور أو صوت فقط)");
  if (!file.size) throw new Error("الملف فارغ");
  if (file.size > MAX_MEDIA_BYTES) throw new Error("حجم الملف أكبر من 16 ميجابايت");
  const ext = (mime.split("/")[1] ?? "bin").replace(/[^a-z0-9]/gi, "") || "bin";
  const path = `${workspaceId}/${conversationId}/${crypto.randomUUID()}.${ext}`;
  const r = await supabase.storage.from(BUCKET).upload(path, file, { contentType: mime });
  if (r.error) throw new Error(`تعذر رفع الملف: ${r.error.message}`);
  return { kind, path, mime };
}

export const mediaUrlQuery = (path: string) =>
  queryOptions({
    queryKey: ["chat-media", path],
    staleTime: 50 * 60 * 1000,
    queryFn: async () => {
      const r = await supabase.storage.from(BUCKET).createSignedUrl(path, 60 * 60);
      if (r.error || !r.data) throw new Error(r.error?.message ?? "تعذر فتح الملف");
      return r.data.signedUrl;
    },
  });
