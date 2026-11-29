// Seven-stage reply engine (server-only): runs Stages 1–7 in exact architectural order.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { STAGE1_ELEMENTS, parseStage1, stage1Input, stage1Instructions } from "@/core/engine/stage1";
import { buildIndex, mergeFile, pickItems, requestedInfo, type UnifiedFile } from "@/core/engine/stage23";
import { recordsStatus } from "@/core/engine/records";
import { parseStage4, stage4Input, stage4Instructions, type Stage4Result } from "@/core/engine/stage4";
import type { Stage5Result } from "@/core/engine/stage5";
import { parseStage6, stage6Input, stage6Instructions } from "@/core/engine/stage6";
import { buildConversationState, type ConversationState } from "@/core/engine/stage7";
import { executeStage5 } from "./stage5-actions.server";
import { attachmentNotes, infoAttachments } from "@/core/engine/media";
import type { Attachment } from "@/core/media";

type DB = SupabaseClient<Database>;
type Conv = Database["public"]["Tables"]["conversations"]["Row"];
const LABELS = Object.fromEntries(STAGE1_ELEMENTS) as Record<string, string>;

export interface ReplyStagesOutput {
  unified: UnifiedFile;
  stage4: Stage4Result;
  stage5: Stage5Result;
  finalReply: string;
  conversationState: ConversationState;
  itemId: string | null;
  autoReplyEnabled: boolean;
  attachments: Attachment[];
}

export async function runReplyStages(db: DB, conv: Conv, a: { text: string; messageId: string | null; key: string; engineRevision?: string | null }): Promise<ReplyStagesOutput> {
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  const [mergeEntries, msgs, last, items, settings, prompts] = await Promise.all([
    db.from("merge_info_entries").select("section_name, section_id, subsection_name, subsection_id, info_name, info_id, info_value, use_when, do_not_use_when, usage_conditions, use_with_whom, do_not_use_with_whom, priority, status, source_method, updated_at, attachments").eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("status", "active"),
    db.from("messages").select("id, direction, body").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(6),
    db.from("engine_events").select("payload").eq("conversation_id", conv.id).not("payload->conversation_state", "is", null).order("created_at", { ascending: false }).limit(1),
    db.from("catalog_items").select("id, name").eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("status", "active"),
    db.from("system_settings").select("ai_tone, ai_language, ai_instructions, auto_reply_enabled").eq("workspace_id", scope.workspace_id).eq("system", scope.system).maybeSingle(),
    db.from("reply_engine_prompts").select("stage, prompt").eq("workspace_id", scope.workspace_id).eq("system", scope.system),
  ]);
  // Owner-saved System Prompt per AI stage (صفحة عملية الرد على العملاء); empty → built-in default.
  const ownerPrompt = (n: number) => prompts.data?.find((p) => p.stage === n)?.prompt ?? null;
  const entries = mergeEntries.data ?? [];
  const index = buildIndex(entries);
  const recent = (msgs.data ?? []).filter((m) => m.id !== a.messageId).reverse().map((m) => ({ direction: m.direction, body: m.body ?? "" }));
  const lastState = (last.data?.[0]?.payload as { conversation_state?: unknown } | undefined)?.conversation_state ?? null;

  // Stage 1 — AI, billed like every paid AI call.
  const { billedAiCall } = await import("./billing.server");
  const { decideAction, draftFinalReply, understandMessage } = await import("@/core/ai/lovable.server");
  const out = await billedAiCall(scope, { operation: "reply_stage1", key: `stage1:${a.key}`, reference: conv.id },
    () => understandMessage(stage1Instructions(ownerPrompt(1)), stage1Input({ lastMessage: a.text, recent, lastState, index })), (r) => r.usage);
  const stage1 = parseStage1(out.raw, index);

  // Stage 2 — fetch the intended item(s), requested merge info and the customer's own records.
  const matchedItems = pickItems(items.data ?? [], stage1.elements.product, conv.item_id);
  const itemIds = matchedItems.map((i) => i.id);
  const primaryItemId = matchedItems.length === 1 ? matchedItems[0]!.id : (conv.item_id ?? null);
  const isEcommerce = scope.system === "ecommerce";
  const [fullItems, variants, knowledge, customer, records, latestOpenOrder, latestClosedOrder] = await Promise.all([
    itemIds.length ? db.from("catalog_items").select("id, name, summary, description, price, currency, attributes").in("id", itemIds).eq("status", "active") : null,
    itemIds.length ? db.from("item_variants").select("item_id, name, option_type, price, stock, notes, attributes").in("item_id", itemIds).eq("status", "active").order("sort_order") : null,
    itemIds.length ? db.from("item_knowledge").select("item_id, kind, title, body").in("item_id", itemIds) : null,
    conv.customer_id ? db.from("customers").select("*").eq("id", conv.customer_id).eq("status", "active").maybeSingle() : null,
    conv.customer_id
      ? (isEcommerce
          ? db.from("orders").select("*").eq("customer_id", conv.customer_id).eq("is_active", true).order("created_at", { ascending: false }).limit(3)
          : db.from("bookings").select("*").eq("customer_id", conv.customer_id).eq("is_active", true).order("created_at", { ascending: false }).limit(3))
      : null,
    conv.customer_id && isEcommerce
      ? db.from("orders").select("*, order_items(item_id, item_name, quantity, unit_price, total_price)")
          .eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("customer_id", conv.customer_id).eq("is_active", true)
          .in("status", ["pending", "confirmed", "shipped"])
          .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle()
      : null,
    conv.customer_id && isEcommerce
      ? db.from("orders").select("*, order_items(item_id, item_name, quantity, unit_price, total_price)")
          .eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("customer_id", conv.customer_id).eq("is_active", true)
          .in("status", ["delivered", "cancelled", "returned"])
          .order("created_at", { ascending: false }).order("id", { ascending: false }).limit(1).maybeSingle()
      : null,
  ]);
  const products = (fullItems?.data ?? []).map(({ id, ...rest }) => ({
    ...rest,
    المتغيرات: (variants?.data ?? []).filter((v) => v.item_id === id).map(({ item_id: _i, ...v }) => v),
    معلومات_المنتج: (knowledge?.data ?? []).filter((k) => k.item_id === id).map(({ item_id: _i, ...k }) => k),
  }));
  const strip = (r: Record<string, unknown> | null | undefined) => r ? Object.fromEntries(Object.entries(r).filter(([k]) => !["workspace_id", "system", "created_by"].includes(k))) : null;

  // Stage 3 — merge into one file for Stage 4.
  const usedInfo = requestedInfo(entries, stage1.requestedIds);
  const customerOps = (records?.data ?? []).map((o) => strip(o as Record<string, unknown>));
  const unified = mergeFile({
    stage1, products, info: usedInfo.map(({ attachments, ...e }) => ({ ...e, ...(attachmentNotes(attachments).length ? { notes_on_attachments: attachmentNotes(attachments) } : {}) })) as typeof usedInfo,
    customerRecords: {
      العميل: strip(customer?.data as Record<string, unknown> | null),
      ...(isEcommerce ? { الطلبات: customerOps } : { الحجوزات: customerOps }),
      ...(isEcommerce ? { حالة_سجلات_الطلبات: recordsStatus(customerOps, latestOpenOrder?.data) } : {}),
      بيانات_العميل_المسجلة: strip(customer?.data as Record<string, unknown> | null),
      آخر_طلب_مفتوح: strip(latestOpenOrder?.data),
      آخر_طلب_مغلق: strip(latestClosedOrder?.data),
    },
  }, LABELS);

  // Stage 4 — AI decision making assisted by code, billed like every paid AI call.
  const s4Out = await billedAiCall(scope, { operation: "reply_stage4", key: `stage4:${a.key}`, reference: conv.id },
    () => decideAction(stage4Instructions(ownerPrompt(4)), stage4Input(unified, lastState)), (r) => r.usage);
  const stage4 = parseStage4(s4Out.raw);

  // Stage 5 — Code executes or verifies/passes through the Stage 4 decision.
  if ('engineRevision' in a) {
    const { assertEngineCurrent } = await import('./reply-engine-selection.server');
    await assertEngineCurrent(db, scope, 'legacy', a.engineRevision ?? null);
  }
  const stage5 = await executeStage5(db, conv, stage4, unified, primaryItemId);

  // Stage 6 — AI drafts and reviews the final customer reply using the owner's prompt and tone/style card.
  const style = {
    tone: settings.data?.ai_tone ?? null,
    dialect: settings.data?.ai_language ?? null,
    instructions: settings.data?.ai_instructions ?? null,
  };
  const s6Out = await billedAiCall(scope, { operation: "reply_stage6", key: `stage6:${a.key}`, reference: conv.id },
    () => draftFinalReply(stage6Instructions(ownerPrompt(6)), stage6Input({ lastMessage: a.text, recent, stage5, style })), (r) => r.usage);
  const finalReply = parseStage6(s6Out.text);

  // Stage 7 — Code builds the updated 17-field conversation state and syncs resolved item on the conversation.
  const conversationState = buildConversationState({ stage1, stage5, finalReply, prevState: lastState });
  if (primaryItemId && primaryItemId !== conv.item_id) {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const up = await supabaseAdmin.from("conversations").update({ item_id: primaryItemId }).eq("id", conv.id).eq("workspace_id", conv.workspace_id);
    if (up.error) console.error("conversation item sync failed", up.error.message);
  }

  return { unified, stage4, stage5, finalReply, conversationState, itemId: primaryItemId, autoReplyEnabled: settings.data?.auto_reply_enabled === true, attachments: finalReply ? infoAttachments(usedInfo, scope.workspace_id, scope.system) : [] };
}
