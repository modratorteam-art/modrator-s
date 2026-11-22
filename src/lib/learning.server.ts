// Supabase ports for the manual-learning approve pipeline (server-only). Writes run as the caller (RLS);
// only delivery uses the admin client, exactly like sendReplyDraft.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { detectAttribute } from "@/core/learning";
import type { ApprovalPorts, Target, ValueScope } from "@/core/learning/approval";
import { parseAttachments } from "@/core/media";
import { validGuidanceMedia } from "@/core/guidance/media";
import type { Json } from "@/integrations/supabase/types";

type DB = SupabaseClient<Database>;
// record_field_values is newer than the generated types.
const anyDb = (db: DB) => db as unknown as { from: (t: string) => any };
function must<D>(r: { data: D; error: { message: string; code?: string } | null }): NonNullable<D> {
  if (r.error) throw new Error(r.error.code === "42501" ? "لا تملك صلاحية الحفظ" : r.error.message);
  return (r.data ?? []) as NonNullable<D>;
}
const valueTable = (s: ValueScope) => s === "item" ? { table: "item_field_values", col: "item_id" } : s === "variant" ? { table: "variant_field_values", col: "variant_id" } : { table: "record_field_values", col: "record_id" };

export async function learningPorts(db: DB, userId: string, draftId: string): Promise<ApprovalPorts> {
  const d = (await db.from("reply_drafts")
    .select("id, workspace_id, system, conversation_id, status, mode, origin, message_id, created_at, messages(body, created_at), conversations(customer_id, item_id, catalog_items(name))")
    .eq("id", draftId).maybeSingle()).data;
  if (!d) throw new Error("الرد غير موجود أو لا تملك صلاحية الوصول");
  if (d.status !== "draft" || d.origin !== "engine" || (d.mode !== "held" && d.mode !== "human")) throw new Error("تم التعامل مع هذا السؤال مسبقًا");
  const role = await db.rpc("has_workspace_role", { _ws: d.workspace_id, _user: userId, _roles: ["owner", "admin"] });
  if (role.error || !role.data) throw new Error("الاعتماد متاح لمالك المساحة أو المدير فقط");
  const ws = d.workspace_id, system = d.system;
  const conv = d.conversations as { customer_id: string | null; item_id: string | null; catalog_items: { name: string } | null } | null;
  const qMsg = d.messages as { body: string | null; created_at: string } | null;
  const question = (qMsg?.body ?? "").trim();

  return {
    async load() {
      const order = must(await db.from("orders").select("id").eq("workspace_id", ws).eq("conversation_id", d.conversation_id).order("created_at", { ascending: false }).limit(1));
      return { question, conversationId: d.conversation_id, customerId: conv?.customer_id ?? null, orderId: order[0]?.id ?? null, itemName: conv?.catalog_items?.name ?? null, attribute: detectAttribute(question) };
    },
    async fields(scope) {
      return must(await db.from("data_fields").select("id, label, scope, active, data_type").eq("workspace_id", ws).eq("system", system).eq("scope", scope));
    },
    async judgeField(a) {
      try {
        const { billedAiCall } = await import("./billing.server");
        const { judgeLearningField } = await import("@/core/ai/lovable.server");
        const r = await billedAiCall({ workspace_id: ws, system }, { operation: "ai_learning_field", key: `learning:${draftId}:${crypto.randomUUID()}`, reference: draftId, estInputTokens: Math.ceil(JSON.stringify(a).length / 2) + 800, estOutputTokens: 300 },
          () => judgeLearningField(a), (x) => x.usage);
        return r.verdict;
      } catch (e) { console.error("learning field AI failed", e); return null; }
    },
    async judgeSection(a) {
      try {
        const { billedAiCall } = await import("./billing.server");
        const { judgeLearningSection } = await import("@/core/ai/lovable.server");
        const r = await billedAiCall({ workspace_id: ws, system }, { operation: "ai_learning_field", key: `learning-section:${draftId}:${crypto.randomUUID()}`, reference: draftId, estInputTokens: Math.ceil(JSON.stringify(a).length / 2) + 400, estOutputTokens: 50 },
          () => judgeLearningSection(a), (x) => x.usage);
        return r.verdict;
      } catch (e) { console.error("learning section AI failed", e); return null; }
    },
    async createField(f) {
      const r = must(await db.from("data_fields").insert({ workspace_id: ws, system, scope: f.scope, field_key: f.field_key, label: f.label, description: f.description, data_type: f.data_type }).select("id").single());
      return r.id;
    },
    async existing(t: Target) {
      if (t.kind === "field_value") {
        const v = valueTable(t.scope);
        const r = must(await anyDb(db).from(v.table).select("value").eq("workspace_id", ws).eq(v.col, t.ownerId).eq("field_id", t.fieldId).limit(1)) as { value: string }[];
        return r[0]?.value || null;
      }
      if (t.kind === "item_knowledge") return must(await db.from("item_knowledge").select("body").eq("workspace_id", ws).eq("item_id", t.itemId).eq("title", t.title).limit(1))[0]?.body ?? null;
      if (t.kind === "variant_notes") return must(await db.from("item_variants").select("notes").eq("workspace_id", ws).eq("id", t.variantId).limit(1))[0]?.notes || null;
      if (t.kind === "customer_notes") return must(await db.from("customers").select("notes").eq("workspace_id", ws).eq("id", t.customerId).limit(1))[0]?.notes || null;
      return must(await db.from("workspace_knowledge").select("body").eq("workspace_id", ws).eq("system", system).eq("title", t.title).limit(1))[0]?.body ?? null;
    },
    async save(t: Target, value: string) {
      if (t.kind === "field_value") {
        const v = valueTable(t.scope);
        const row: Record<string, unknown> = { workspace_id: ws, system, field_id: t.fieldId, value, [v.col]: t.ownerId };
        if (v.table === "record_field_values") row["scope"] = t.scope;
        must(await anyDb(db).from(v.table).upsert(row, { onConflict: `${v.col},field_id` }).select("id"));
      } else if (t.kind === "item_knowledge") {
        const ex = must(await db.from("item_knowledge").select("id").eq("workspace_id", ws).eq("item_id", t.itemId).eq("title", t.title).limit(1));
        if (ex[0]) must(await db.from("item_knowledge").update({ body: value }).eq("id", ex[0].id).select("id"));
        else must(await db.from("item_knowledge").insert({ workspace_id: ws, system, item_id: t.itemId, kind: "faq", title: t.title, body: value }).select("id"));
      } else if (t.kind === "variant_notes") {
        must(await db.from("item_variants").update({ notes: value }).eq("id", t.variantId).eq("workspace_id", ws).select("id"));
      } else if (t.kind === "customer_notes") {
        must(await db.from("customers").update({ notes: value }).eq("id", t.customerId).eq("workspace_id", ws).select("id"));
      } else {
        const ex = must(await db.from("workspace_knowledge").select("id").eq("workspace_id", ws).eq("system", system).eq("title", t.title).limit(1));
        if (ex[0]) must(await db.from("workspace_knowledge").update({ body: value }).eq("id", ex[0].id).select("id"));
        else must(await db.from("workspace_knowledge").insert({ workspace_id: ws, system, kind: t.ruleKind, title: t.title, body: value, keywords: [] }).select("id"));
      }
    },
    async recordConflict(t, existing, proposed, ctx) {
      let source = "";
      if (t.kind === "workspace_knowledge") {
        const rows = must(await db.from("workspace_knowledge").select("id").eq("workspace_id", ws).eq("system", system).eq("title", t.title).eq("active", true).limit(1));
        if (rows[0]) source = `knowledge:${rows[0].id}`;
      } else if (t.kind === "field_value") source = `${t.scope}:${t.ownerId}`;
      else if (t.kind === "item_knowledge") source = `item:${t.itemId}`;
      else if (t.kind === "variant_notes") source = `variant:${t.variantId}`;
      else source = `customer:${t.customerId}`;
      // Decision logs are engine-owned. The caller was authorized above before using the privileged logging port.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      must(await supabaseAdmin.from("guidance_decisions").insert({ workspace_id: ws, system, conversation_id: ctx.conversationId,
        path: "manual_learning_conflict", message_intent: ctx.question,
        data_status: { item_id: conv?.item_id ?? null, conflict_alert: { detected: true, reason: "الرد المقترح يختلف عن المعلومة المعتمدة الحالية", reply_a: existing, reply_b: proposed, source_a: source, source_b: "" } },
      }));
    },
    async phrase(a) {
      const { billedAiCall } = await import("./billing.server");
      const { phraseLearnedReply } = await import("@/core/ai/lovable.server");
      const [msgs, st] = await Promise.all([
        db.from("messages").select("direction, body, created_at").eq("conversation_id", a.conversationId).order("created_at", { ascending: false }).limit(8),
        db.from("system_settings").select("ai_tone, ai_language, ai_instructions").eq("workspace_id", ws).eq("system", system).maybeSingle(),
      ]);
      const history = (msgs.data ?? []).reverse().map((m) => ({ direction: m.direction, body: m.body ?? "" }));
      const style = st.data ? { tone: st.data.ai_tone, dialect: st.data.ai_language, instructions: st.data.ai_instructions } : null;
      const r = await billedAiCall({ workspace_id: ws, system }, { operation: "ai_reply_call", key: `learning-phrase:${draftId}:${crypto.randomUUID()}`, reference: draftId, estInputTokens: Math.ceil(JSON.stringify(a).length / 2) + 1500, estOutputTokens: 300 },
        () => phraseLearnedReply({ question: a.question, instruction: a.instruction, history, style }), (x) => x.usage);
      return r.reply || null;
    },
    async checkMedia(media) {
      for (const a of media) {
        if (!validGuidanceMedia(a, ws, system)) throw new Error("مرفق من مساحة عمل أو نظام آخر");
        const r = await db.storage.from("chat-media").createSignedUrl(a.path, 60);
        if (r.error || !r.data) throw new Error("المرفق غير موجود أو لا تملك صلاحية الوصول إليه");
      }
    },
    async deliver(id, body, attachments) {
      // The held draft becomes the owner's approved reply (manual origin, so a paused conversation can still send it).
      const now = new Date().toISOString();
      const up = must(await db.from("reply_drafts").update({ body, attachments: attachments.map((a) => ({ kind: a.kind, path: a.path, mime: a.mime })) as unknown as Json, status: "approved", origin: "manual", mode: "human", approved_by: userId, approved_at: now, created_by: userId })
        .eq("id", id).eq("status", "draft").select("id"));
      if (!up.length) throw new Error("تم التعامل مع هذا السؤال مسبقًا");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { deliverDraft } = await import("./channels.server");
      const r = await deliverDraft(supabaseAdmin, id, { actorId: userId }) as { status: string; error?: string | null };
      return { status: r.status, error: r.error ?? null };
    },
    async createGuidanceCard(card) {
      if (!card.title.trim()) throw new Error("عنوان بطاقة التوجيه إلزامي");
      const r = must(await db.from("guidance_cards").insert({ ...card, title: card.title.trim(), workspace_id: ws, system, status: "active", situation_ids: [], created_by: userId, do_media: card.do_media as unknown as Json }).select("id").single());
      return r.id;
    },
    async loadCard(cardId) {
      const r = await db.from("guidance_cards").select("id, description, resolve_text, dont_text, item_ids, do_media, dont_media").eq("id", cardId).eq("workspace_id", ws).eq("system", system).eq("status", "active").maybeSingle();
      return r.data ? { id: r.data.id, description: r.data.description ?? "", resolve_text: r.data.resolve_text, dont_text: r.data.dont_text, item_ids: r.data.item_ids ?? [], do_media: parseAttachments(r.data.do_media), dont_media: parseAttachments(r.data.dont_media) } : null;
    },
    async updateCard(cardId, patch) {
      const rows = must(await db.from("guidance_cards").update({ description: patch.description, dont_text: patch.dont_text, item_ids: patch.item_ids, ...(patch.do_media ? { do_media: patch.do_media as unknown as Json } : {}) }).eq("id", cardId).eq("workspace_id", ws).eq("system", system).eq("status", "active").select("id"));
      if (!rows.length) throw new Error("لا تملك صلاحية تعديل هذه البطاقة");
    },
    async timeline() {
      const since = qMsg?.created_at ?? d.created_at;
      const r = must(await db.from("messages").select("id, direction, body, created_at").eq("conversation_id", d.conversation_id).gt("created_at", since).order("created_at", { ascending: true }).limit(50));
      return { questionId: d.message_id, questionAt: since, questionBody: question, after: r.filter((m) => m.id !== d.message_id).map((m) => ({ id: m.id, direction: m.direction, body: m.body ?? "", created_at: m.created_at })) };
    },
    async cancelDraft(id, reason) {
      must(await db.from("reply_drafts").update({ status: "cancelled", hold_reason: reason }).eq("id", id).eq("status", "draft").select("id"));
    },
    async reprocess(conversationId, latest) {
      // Same path as a fresh inbound: process + send under one lease; the new card is already saved, so it applies.
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { processEvent } = await import("./engine.server");
      const { deliverDraft } = await import("./channels.server");
      const { lovableIntentProvider } = await import("@/core/ai/lovable.server");
      const { withConversationLease } = await import("./lease.server");
      let status = "failed"; let error: string | null = "لم يُنتج المحرك ردًا جديدًا";
      await withConversationLease(conversationId, async (lease) => {
        const out = await processEvent(supabaseAdmin, null, { conversationId, eventType: "customer_message", text: latest.body, messageId: latest.id, dedupeKey: `relearn:${draftId}:${latest.id}` }, lovableIntentProvider, { lease });
        for (const id of (out as { drafts?: string[] }).drafts ?? []) {
          const r = await deliverDraft(supabaseAdmin, id, { onlyAuto: true, lease }) as { status: string; error?: string | null };
          status = r.status; error = r.error ?? null;
        }
      });
      return { status, error };
    },
    async resume(conversationId) {
      const { resumeAuto } = await import("./engine.server");
      await resumeAuto(db, userId, conversationId);
    },
  };
}
