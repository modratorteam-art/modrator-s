// Shared AI provider, image description and voice transcription. Server-only.
// Operating provider: OpenAI directly with the admin-managed "Usage" key + configured model when both are set;
// otherwise the previous Lovable gateway path stays active so nothing currently working breaks.
import { createOpenAI } from "@ai-sdk/openai";
import { streamText } from "ai";

const MODEL = "openai/gpt-6-astra";
export const GATEWAY_TRANSCRIBE_MODEL = "openai/gpt-transcribe";

export interface ResolvedAi { provider: "openai" | "lovable"; model: string; transcribeModel: string; key: string; client: ReturnType<typeof createOpenAI> }

/** Resolve the operating provider per call (keys can be replaced from the admin UI without redeploy). */
export async function resolveAi(): Promise<ResolvedAi | null> {
  const { getOpenAiKey } = await import("@/lib/openai-keys.server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const [key, st] = await Promise.all([getOpenAiKey("usage"), supabaseAdmin.from("billing_settings").select("openai_chat_model, openai_transcribe_model").eq("id", 1).maybeSingle()]);
  const chat = st.data?.openai_chat_model?.trim();
  if (key && chat) {
    return { provider: "openai", model: chat, transcribeModel: st.data?.openai_transcribe_model?.trim() || "", key, client: createOpenAI({ apiKey: key }) };
  }
  const lk = process.env["LOVABLE_API_KEY"];
  if (!lk) return null;
  return {
    provider: "lovable", model: MODEL, transcribeModel: GATEWAY_TRANSCRIBE_MODEL, key: lk,
    client: createOpenAI({ baseURL: "https://ai.gateway.lovable.dev/v1", apiKey: lk, headers: { "Lovable-API-Key": lk, "X-Lovable-AIG-SDK": "vercel-ai-sdk" } }),
  };
}

const opts = (ai: ResolvedAi) => (ai.provider === "lovable"
  ? { openai: { store: false, forceReasoning: true, reasoningEffort: "low" } }
  : { openai: { store: false } }) as any;

export interface AiUsage { model: string; inputTokens: number | null; outputTokens: number | null }

/** Short Arabic description of a customer image (vision), used as text for the engines. */
export async function describeImage(url: string): Promise<{ text: string; usage: AiUsage }> {
  const ai = await resolveAi();
  if (!ai) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const result = streamText({
    model: ai.client.responses(ai.model),
    instructions: "صف الصورة التي أرسلها العميل باختصار بالعربية (جملة إلى ثلاث جمل)، واذكر أي نص أو منتج أو رقم ظاهر فيها. لا تخمّن ما ليس ظاهرًا.",
    messages: [{ role: "user", content: [{ type: "image", image: new URL(url) }] }],
    maxRetries: 0,
    providerOptions: opts(ai),
  });
  const text = (await result.text).trim();
  const u = await Promise.resolve(result.usage).catch(() => null);
  return { text, usage: { model: ai.model, inputTokens: u?.inputTokens ?? null, outputTokens: u?.outputTokens ?? null } };
}

/** Pull token usage from a transcription response/event; duration-billed responses return null (never estimated). */
export function transcriptUsage(u: any): { input: number; output: number } | null {
  if (!u || (u.type && u.type !== "tokens")) return null;
  const i = Number(u.input_tokens), o = Number(u.output_tokens);
  return Number.isFinite(i) && Number.isFinite(o) ? { input: i, output: o } : null;
}

/** Voice transcription through the operating provider. Returns token usage when the provider reports it. */
export async function transcribeAudio(bytes: ArrayBuffer, mime: string, ai: ResolvedAi): Promise<{ text: string; usage: AiUsage }> {
  if (!ai.transcribeModel) throw new Error("لم يُحدَّد نموذج تفريغ الصوت في إعدادات OpenAI");
  const form = new FormData();
  form.append("model", ai.transcribeModel);
  form.append("file", new File([bytes], `voice.${(mime.split("/")[1] ?? "webm").split(";")[0]}`, { type: mime.split(";")[0] ?? mime }));
  form.append("response_format", "json");
  const base = ai.provider === "openai" ? "https://api.openai.com/v1" : "https://ai.gateway.lovable.dev/v1";
  if (ai.provider === "lovable") form.append("stream", "true");
  const res = await fetch(`${base}/audio/transcriptions`, { method: "POST", headers: { Authorization: `Bearer ${ai.key}` }, body: form });
  if (!res.ok || !res.body) throw new Error(`فشل تفريغ الصوت (${res.status}): ${(await res.text().catch(() => "")).slice(0, 200)}`);
  const mk = (text: string, u: any) => { const t = transcriptUsage(u); return { text: text.trim(), usage: { model: ai.transcribeModel, inputTokens: t?.input ?? null, outputTokens: t?.output ?? null } }; };
  if (ai.provider === "openai") { const j: any = await res.json(); return mk(String(j.text ?? ""), j.usage); }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "", text = "", final: string | null = null, usage: any = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const l of lines) {
      if (!l.startsWith("data:")) continue;
      const d = l.slice(5).trim();
      if (!d || d === "[DONE]") continue;
      try {
        const j = JSON.parse(d);
        if (j.type === "transcript.text.delta") text += j.delta ?? "";
        else if (j.type === "transcript.text.done") { final = j.text ?? text; usage = j.usage ?? null; }
        else if (j.error) throw new Error(j.error.message ?? "خطأ في التفريغ");
      } catch (e) { if (e instanceof Error && !(e instanceof SyntaxError)) throw e; }
    }
  }
  return mk(final ?? text, usage);
}

