// Media storage + understanding (image description, voice transcription). Server-only, admin client.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { MAX_MEDIA_BYTES, type Attachment } from "@/core/media";

type DB = SupabaseClient<Database>;
const BUCKET = "chat-media";

export async function storeMedia(db: DB, workspaceId: string, conversationId: string, bytes: ArrayBuffer, mime: string) {
  if (!bytes.byteLength || bytes.byteLength > MAX_MEDIA_BYTES) throw new Error("حجم الملف غير مسموح");
  const ext = (mime.split("/")[1] ?? "bin").split(";")[0];
  const path = `${workspaceId}/${conversationId}/${crypto.randomUUID()}.${ext}`;
  const r = await db.storage.from(BUCKET).upload(path, bytes, { contentType: mime });
  if (r.error) throw new Error(r.error.message);
  return path;
}

export async function signedUrl(db: DB, path: string, seconds = 60 * 60 * 24) {
  const r = await db.storage.from(BUCKET).createSignedUrl(path, seconds);
  if (r.error || !r.data) throw new Error(r.error?.message ?? "تعذر إنشاء رابط الملف");
  return r.data.signedUrl;
}

/** Voice transcription, billed through the same hold → settle accounting as every other AI call. */
async function transcribe(bytes: ArrayBuffer, mime: string, path: string): Promise<string> {
  const { resolveAi, transcribeAudio } = await import("@/core/ai/lovable.server");
  const ai = await resolveAi();
  if (!ai) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const { billedAiCall } = await import("./billing.server");
  const ws = path.split("/")[0]!;
  const r = await billedAiCall({ workspace_id: ws, system: null },
    { operation: "ai_voice_transcribe", key: `voice:${path}`, estInputTokens: 2000, estOutputTokens: 500, target: { provider: ai.provider, model: ai.transcribeModel } },
    () => transcribeAudio(bytes, mime, ai), (x) => x.usage);
  return r.text;
}

/** Fill `understood` for each attachment that lacks it. Failures are recorded as null, never thrown. */
export async function understand(db: DB, atts: Attachment[], bytesByPath: Map<string, ArrayBuffer> = new Map()): Promise<Attachment[]> {
  const { describeImage } = await import("@/core/ai/lovable.server");
  return Promise.all(atts.map(async (a) => {
    if (a.understood) return a;
    try {
      if (a.kind === "audio") {
        let bytes = bytesByPath.get(a.path);
        if (!bytes) {
          const r = await db.storage.from(BUCKET).download(a.path);
          if (r.error || !r.data) throw new Error(r.error?.message ?? "تعذر تحميل الصوت");
          bytes = await r.data.arrayBuffer();
        }
        return { ...a, understood: (await transcribe(bytes, a.mime, a.path)) || null };
      }
      const { billedAiCall } = await import("./billing.server");
      const url = await signedUrl(db, a.path, 600);
      const ws = a.path.split("/")[0]!;
      const d = await billedAiCall({ workspace_id: ws, system: null }, { operation: "ai_image_describe", key: `image:${a.path}`, estInputTokens: 3000, estOutputTokens: 600 },
        () => describeImage(url), (r) => r.usage);
      return { ...a, understood: d.text || null };
    } catch (e) {
      console.error("media understanding failed", e instanceof Error ? e.message : e);
      return { ...a, understood: null };
    }
  }));
}
