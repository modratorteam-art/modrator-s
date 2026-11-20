// Supabase ports for the manual-learning approve pipeline (server-only). Writes run as the caller (RLS);
// only delivery uses the admin client, exactly like sendReplyDraft.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { detectAttribute } from "@/core/learning";
import type { ApprovalPorts, Target, ValueScope } from "@/core/learning/approval";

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
    .select("id, workspace_id, system, conversation_id, status, mode, origin, messages(body), conversations(customer_id, item_id, catalog_items(name))")
    .eq("id", draftId).maybeSingle()).data;
  if (!d) throw new Error("الرد غير موجود أو لا تملك صلاحية الوصول");
  if (d.status !== "draft" || d.origin !== "engine" || (d.mode !== "held" && d.mode !== "human")) throw new Error("تم التعامل مع هذا السؤال مسبقًا");
  const role = await db.rpc("has_workspace_role", { _ws: d.workspace_id, _user: userId, _roles: ["owner", "admin"] });
  if (role.error || !role.data) throw new Error("الاعتماد متاح لمالك المساحة أو المدير فقط");
  const ws = d.workspace_id, system = d.system;
  const conv = d.conversations as { customer_id: string | null; item_id: string | null; catalog_items: { name: string } | null } | null;
  const question = ((d.messages as { body: string | null } | null)?.body ?? "").trim();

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
    async deliver(id, body) {
      // The held draft becomes the owner's approved reply (manual origin, so a paused conversation can still send it).
      const now = new Date().toISOString();
      const up = must(await db.from("reply_drafts").update({ body, status: "approved", origin: "manual", mode: "human", approved_by: userId, approved_at: now, created_by: userId })
        .eq("id", id).eq("status", "draft").select("id"));
      if (!up.length) throw new Error("تم التعامل مع هذا السؤال مسبقًا");
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const { deliverDraft } = await import("./channels.server");
      const r = await deliverDraft(supabaseAdmin, id, { actorId: userId }) as { status: string; error?: string | null };
      return { status: r.status, error: r.error ?? null };
    },
    async createGuidanceCard(card) {
      const r = must(await db.from("guidance_cards").insert({ workspace_id: ws, system, status: "active", created_by: userId, ...card }).select("id").single());
      return r.id;
    },
    async resume(conversationId) {
      const { resumeAuto } = await import("./engine.server");
      await resumeAuto(db, userId, conversationId);
    },
  };
}
