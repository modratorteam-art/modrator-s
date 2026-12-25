import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import {
  buildConversationOrderPrompt,
  buildCustomerOrderSummaryMessage,
  extractPhonesFromConversationMessages,
  findDuplicateOrderMatch,
  matchesConversationSearchQuery,
  normalizePhoneDigits,
  parseConversationOrderFlexible,
  type ConversationOrderProduct,
  type DuplicateOrder,
  type DuplicateMatchReason,
} from "@/core/conversations/conversation-order";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

type Db = SupabaseClient<Database>;
type System = Database["public"]["Enums"]["business_system"];
type Customer = {
  id: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  alternate_phone: string | null;
  address?: string | null;
  city?: string | null;
  governorate?: string | null;
  landmark?: string | null;
  notes?: string | null;
};
type Message = {
  id: string;
  conversation_id: string;
  direction: string;
  body: string | null;
  created_at: string;
};
type Conversation = {
  id: string;
  subject?: string | null;
  customer_id: string | null;
  customers?: Customer | Customer[] | null;
  last_message_at?: string | null;
};
type ConversationOrderResult =
  | {
      status: "duplicate_found";
      existingOrder: {
        id: string;
        reference: string | null;
        status: string;
        total: number | null;
        currency: string;
        createdAt: string;
        matchReason: DuplicateMatchReason;
      };
    }
  | {
      status: "created";
      summaryMessage: string;
      replySent: boolean;
      replyWarning: string | null;
      createdOrder: {
        id: string;
        reference: string;
        customerId: string | null;
        conversationId: string;
        total: number | null;
      };
    };

function check(error: { message?: string } | null): void {
  if (error) throw new Error(error.message ?? "تعذر إتمام الاستعلام");
}
function customerOf(value: Conversation["customers"]): Customer | null {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}
function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function uniquePhones(values: Array<string | null | undefined>): string[] {
  return [
    ...new Set(
      values
        .filter((v): v is string => typeof v === "string")
        .map(normalizePhoneDigits)
        .filter((v) => v.length >= 3),
    ),
  ];
}
function grouped(messages: Message[]): Map<string, Message[]> {
  const map = new Map<string, Message[]>();
  for (const m of messages) map.set(m.conversation_id, [...(map.get(m.conversation_id) ?? []), m]);
  for (const list of map.values()) list.sort((a, b) => a.created_at.localeCompare(b.created_at));
  return map;
}

async function workspaceScope(
  db: Db,
  workspaceId: string,
): Promise<{ system: System; defaultShippingFee: number | null }> {
  const result = await db
    .from("workspaces")
    .select("system,default_shipping_fee")
    .eq("id", workspaceId)
    .maybeSingle();
  check(result.error);
  if (!result.data) throw new Error("المساحة غير موجودة");
  return {
    system: result.data.system as System,
    defaultShippingFee:
      result.data.default_shipping_fee == null ? null : Number(result.data.default_shipping_fee),
  };
}

export async function searchConversationsByContent(
  db: Db,
  workspaceId: string,
  rawQuery: string,
): Promise<{ conversationIds: string[]; matchedByMessageIds: string[] }> {
  const { system } = await workspaceScope(db, workspaceId);
  const conversationsResult = await db
    .from("conversations")
    .select("id,subject,customer_id,last_message_at,customers(id,name,email,phone,alternate_phone)")
    .eq("workspace_id", workspaceId)
    .eq("system", system)
    .order("last_message_at", { ascending: false })
    .limit(1000);
  check(conversationsResult.error);
  const conversations = (conversationsResult.data ?? []) as Conversation[];
  const ids = conversations.map((c) => c.id);
  if (ids.length === 0) return { conversationIds: [], matchedByMessageIds: [] };
  const messagesResult = await db
    .from("messages")
    .select("id,conversation_id,body,direction,created_at")
    .eq("workspace_id", workspaceId)
    .eq("system", system)
    .in("conversation_id", ids)
    .in("direction", ["inbound", "outbound"])
    .order("created_at", { ascending: false })
    .limit(6000);
  check(messagesResult.error);
  const byConversation = grouped((messagesResult.data ?? []) as Message[]);
  const conversationIds: string[] = [];
  const matchedByMessageIds: string[] = [];
  for (const conversation of conversations) {
    const customer = customerOf(conversation.customers);
    const messages = byConversation.get(conversation.id) ?? [];
    const result = matchesConversationSearchQuery(
      {
        subject: conversation.subject ?? null,
        customerName: customer?.name ?? null,
        customerEmail: customer?.email ?? null,
        customerPhone: customer?.phone ?? null,
        customerAlternatePhone: customer?.alternate_phone ?? null,
        messageBodies: messages.map((m) => text(m.body)).filter(Boolean),
        conversationPhones: extractPhonesFromConversationMessages(messages),
      },
      rawQuery,
    );
    if (result.matched) conversationIds.push(conversation.id);
    if (result.matchedByMessage) matchedByMessageIds.push(conversation.id);
  }
  return { conversationIds, matchedByMessageIds };
}

async function activeOrders(
  db: Db,
  workspaceId: string,
  system: System,
): Promise<DuplicateOrder[]> {
  const rows: DuplicateOrder[] = [];
  for (let offset = 0; ; offset += 1000) {
    const result = await db
      .from("orders")
      .select(
        "id,reference,status,total,currency,created_at,is_active,customer_id,conversation_id,phone",
      )
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .range(offset, offset + 999);
    check(result.error);
    const page = (result.data ?? []) as DuplicateOrder[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

export async function createOrderFromConversationById(params: {
  userDb: Db;
  adminDb: Db;
  workspaceId: string;
  conversationId: string;
  allowDuplicate?: boolean;
  actorId?: string | null;
}): Promise<ConversationOrderResult> {
  const { userDb, adminDb, workspaceId, conversationId, allowDuplicate } = params;
  const { system, defaultShippingFee } = await workspaceScope(userDb, workspaceId);
  const conversationResult = await userDb
    .from("conversations")
    .select(
      "id,subject,customer_id,customers(id,name,phone,alternate_phone,email,address,city,governorate,landmark,notes)",
    )
    .eq("id", conversationId)
    .eq("workspace_id", workspaceId)
    .eq("system", system)
    .maybeSingle();
  check(conversationResult.error);
  const conversation = conversationResult.data as Conversation | null;
  if (!conversation) throw new Error("المحادثة غير موجودة في هذه المساحة");
  const customer = customerOf(conversation.customers);
  const messagesResult = await userDb
    .from("messages")
    .select("id,conversation_id,body,direction,created_at")
    .eq("workspace_id", workspaceId)
    .eq("system", system)
    .eq("conversation_id", conversationId)
    .in("direction", ["inbound", "outbound"])
    .not("body", "is", null)
    .order("created_at", { ascending: false })
    .limit(300);
  check(messagesResult.error);
  const messages = ((messagesResult.data ?? []) as Message[])
    .filter((m) => text(m.body))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const phones = uniquePhones([
    customer?.phone,
    customer?.alternate_phone,
    ...extractPhonesFromConversationMessages(messages),
  ]);
  const duplicate = findDuplicateOrderMatch(await activeOrders(adminDb, workspaceId, system), {
    conversationId,
    customerId: conversation.customer_id ?? null,
    phones,
  });
  if (duplicate && allowDuplicate !== true)
    return {
      status: "duplicate_found",
      existingOrder: {
        id: duplicate.id,
        reference: duplicate.reference,
        status: duplicate.status,
        total: duplicate.total,
        currency: duplicate.currency,
        createdAt: duplicate.created_at,
        matchReason: duplicate.matchReason,
      },
    };
  if (messages.length === 0)
    throw new Error("لا توجد رسائل كافية في هذه المحادثة لاستخراج بيانات الطلب");
  const latestMessageId = messages[messages.length - 1]?.id;
  if (!latestMessageId)
    throw new Error("لا توجد رسائل كافية في هذه المحادثة لاستخراج بيانات الطلب");
  const [productsResult, variantsResult, regionsResult] = await Promise.all([
    userDb
      .from("catalog_items")
      .select("id,name,price")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .eq("status", "active")
      .order("name", { ascending: true })
      .limit(2000),
    userDb
      .from("item_variants")
      .select("id,item_id,name,price,status")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .eq("status", "active")
      .order("created_at", { ascending: true })
      .limit(5000),
    userDb
      .from("shipping_regions")
      .select("id,name,price")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .order("name", { ascending: true })
      .limit(1000),
  ]);
  check(productsResult.error);
  check(variantsResult.error);
  check(regionsResult.error);
  const variants = (variantsResult.data ?? []) as Array<{
    id: string;
    item_id: string;
    name: string;
    price: number | null;
  }>;
  const products = (
    (productsResult.data ?? []) as Array<{ id: string; name: string; price: number | null }>
  ).map((p) => ({
    ...p,
    price: p.price == null ? null : Number(p.price),
    variants: variants
      .filter((v) => v.item_id === p.id)
      .map((v) => ({ id: v.id, name: v.name, price: v.price == null ? null : Number(v.price) })),
  })) satisfies ConversationOrderProduct[];
  const regions = (
    (regionsResult.data ?? []) as Array<{ id: string; name: string; price: number | null }>
  ).map((r) => ({ ...r, price: r.price == null ? null : Number(r.price) }));
  const transcript = messages
    .map((m) => `${m.direction === "inbound" ? "العميل" : "المتجر"}: ${text(m.body)}`)
    .join("\n");
  const [{ resolveAi }, { billedAiCall }] = await Promise.all([
    import("@/core/ai/lovable.server"),
    import("./billing.server"),
  ]);
  const provider = await resolveAi();
  if (!provider) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const aiResult = await billedAiCall(
    { workspace_id: workspaceId, system },
    {
      operation: "conversation_order",
      key: `conv_order:${workspaceId}:${conversationId}:${latestMessageId}:${allowDuplicate ? "dup" : "new"}`,
      estInputTokens: 7000,
      estOutputTokens: 1400,
      target: { provider: provider.provider, model: provider.model },
    },
    async () => {
      const response = streamText({
        model: provider.client.responses(provider.model),
        instructions: buildConversationOrderPrompt({
          transcript,
          products,
          regions,
          defaultShippingFee,
          customerName: customer?.name ?? null,
          customerPhone: customer?.phone ?? null,
        }),
        prompt: "أخرج بيانات الطلب في JSON فقط.",
        maxRetries: 0,
        providerOptions: { openai: { store: false } } as never,
      });
      const responseText = (await response.text).trim();
      const usage = await Promise.resolve(response.usage).catch(() => null);
      return {
        text: responseText,
        usage: {
          model: provider.model,
          inputTokens: usage?.inputTokens ?? null,
          outputTokens: usage?.outputTokens ?? null,
        },
      };
    },
    (result) => result.usage,
  );
  const extracted = parseConversationOrderFlexible(extractJson(aiResult.text));
  const productById = new Map(products.map((p) => [p.id, p]));
  const variantById = new Map(variants.map((v) => [v.id, v]));
  const lines = (extracted.items ?? []).map((line) => {
    const product = line.itemId ? productById.get(line.itemId) : undefined;
    const candidate = line.variantId ? variantById.get(line.variantId) : undefined;
    const variant = product && candidate?.item_id === product.id ? candidate : undefined;
    const quantity = line.quantity && line.quantity > 0 ? line.quantity : 1;
    const unitPrice = line.unitPrice ?? variant?.price ?? product?.price ?? null;
    return {
      item_id: product?.id ?? null,
      variant_id: variant?.id ?? null,
      item_name: product?.name ?? (text(line.itemName) || text(line.variantName) || "منتج"),
      quantity,
      unit_price: unitPrice,
      total_price: unitPrice == null ? null : Math.round(unitPrice * quantity * 100) / 100,
      notes: text(line.notes) || null,
    };
  });
  const priced = lines.length > 0 && lines.every((l) => l.unit_price !== null);
  const subtotal = priced
    ? Math.round(lines.reduce((sum, l) => sum + (l.total_price ?? 0), 0) * 100) / 100
    : null;
  const shipping = extracted.shippingAmount ?? defaultShippingFee;
  const discount = extracted.discountAmount ?? 0;
  const total =
    priced && subtotal !== null && shipping !== null
      ? Math.round(Math.max(0, subtotal + shipping - discount) * 100) / 100
      : (extracted.total ?? null);
  const recipientName = text(extracted.recipientName) || customer?.name || null;
  const phone =
    text(extracted.phone) || customer?.phone || customer?.alternate_phone || phones[0] || null;
  const shippingAddress = text(extracted.shippingAddress) || customer?.address || null;
  const shippingCity =
    text(extracted.shippingCity) || customer?.city || customer?.governorate || null;
  const notes = text(extracted.notes) || null;
  if (lines.length === 0) throw new Error("لا يمكن إنشاء طلب بلا أصناف محفوظة");
  const orderId = crypto.randomUUID();
  const reference = orderId.replace(/-/g, "").slice(0, 8).toUpperCase();
  const orderResult = await (
    adminDb as unknown as {
      rpc: (
        name: "create_order_with_items",
        args: { p_order: Record<string, unknown>; p_items: Array<Record<string, unknown>> },
      ) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
    }
  ).rpc("create_order_with_items", {
    p_order: {
      id: orderId,
      workspace_id: workspaceId,
      system,
      customer_id: conversation.customer_id ?? null,
      conversation_id: conversationId,
      reference,
      total,
      subtotal,
      shipping_amount: shipping ?? 0,
      discount_amount: discount,
      currency: "EGP",
      status: "pending",
      status_source: "manual",
      is_active: true,
      recipient_name: recipientName,
      phone,
      shipping_address: shippingAddress,
      shipping_city: shippingCity,
      notes,
    },
    p_items: lines.map((line) => ({ ...line, workspace_id: workspaceId, system })),
  });
  check(orderResult.error);
  if (!orderResult.data) throw new Error("تعذر إنشاء الطلب");
  void import("./dafter-sync.server")
    .then(({ dispatchOrderToDafter }) => dispatchOrderToDafter(orderId, "order.created"))
    .catch((error: unknown) =>
      console.error(
        "Dafter create dispatch failed",
        error instanceof Error ? error.message : error,
      ),
    );
  const firstItem = lines.find((line) => line.item_id !== null)?.item_id;
  const link = await adminDb
    .from("conversations")
    .update({ order_id: orderId, ...(firstItem ? { item_id: firstItem } : {}) })
    .eq("id", conversationId)
    .eq("workspace_id", workspaceId)
    .eq("system", system);
  const lastInboundMessageId =
    [...messages].reverse().find((message) => message.direction === "inbound")?.id ?? null;
  const customerSummaryBody = buildCustomerOrderSummaryMessage({
    reference,
    recipientName,
    phone,
    shippingCity,
    shippingAddress,
    lines: lines.map((line) => ({
      itemName: line.item_name,
      quantity: line.quantity,
      unitPrice: line.unit_price,
      totalPrice: line.total_price,
    })),
    subtotal,
    shippingAmount: shipping,
    discountAmount: discount,
    total,
    currency: "EGP",
    notes,
  });
  let replySent = false;
  let replyWarning: string | null = null;
  try {
    const outbox = await adminDb
      .from("manual_outbox")
      .insert({
        workspace_id: workspaceId,
        system,
        conversation_id: conversationId,
        message_id: lastInboundMessageId,
        body: customerSummaryBody,
        status: "approved",
        created_by: params.actorId ?? null,
        attachments: [],
      })
      .select("id")
      .single();
    if (outbox.error || !outbox.data) {
      replyWarning = outbox.error?.message ?? "تعذر حفظ رسالة ملخص الطلب للإرسال";
    } else {
      const { deliverDraft } = await import("./channels.server");
      const delivery = await deliverDraft(adminDb, outbox.data.id, {
        actorId: params.actorId ?? null,
      });
      if (delivery.status === "accepted" || delivery.status === "sent") {
        replySent = true;
      } else {
        replyWarning = `لم تُرسل رسالة الملخص للعميل (${delivery.status})`;
      }
    }
  } catch (error) {
    replyWarning = error instanceof Error ? error.message : "تعذر إرسال رسالة الملخص للعميل";
  }
  const summaryMessage = `تم إنشاء الطلب بنجاح. المرجع: ${reference}${total !== null ? `، الإجمالي: ${total} EGP` : ""}.${replySent ? " وتم إرسال ملخص الطلب للعميل." : replyWarning ? ` (${replyWarning})` : ""}${link.error ? " تعذر ربط المحادثة بالطلب تلقائياً." : ""}`;
  return {
    status: "created",
    summaryMessage,
    replySent,
    replyWarning,
    createdOrder: {
      id: orderId,
      reference,
      customerId: conversation.customer_id ?? null,
      conversationId,
      total,
    },
  };
}
