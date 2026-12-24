import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import {
  buildConversationOrderPrompt,
  extractPhonesFromConversationMessages,
  findDuplicateOrderMatch,
  matchesCustomerConversationQuery,
  normalizePhoneDigits,
  parseConversationOrderFlexible,
  type ConversationOrderProduct,
  type DuplicateOrder,
} from "@/core/customers/conversation-order";
import type { Database } from "@/integrations/supabase/types";

type Db = any;
type System = Database["public"]["Enums"]["business_system"];
type CustomerRow = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  alternate_phone: string | null;
  address?: string | null;
  city?: string | null;
  governorate?: string | null;
  landmark?: string | null;
  notes?: string | null;
};
type ConversationRow = { id: string; customer_id: string | null; updated_at: string };
type MessageRow = {
  id: string;
  conversation_id: string;
  direction: "inbound" | "outbound";
  body: string | null;
  created_at: string;
};

function throwQueryError(error: { message?: string } | null): void {
  if (error) throw new Error(error.message ?? "تعذر إتمام الاستعلام");
}

function nonEmptyText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

async function getWorkspaceScope(
  db: Db,
  workspaceId: string,
): Promise<{
  system: System;
  defaultShippingFee: number | null;
}> {
  const result = await db
    .from("workspaces")
    .select("system,default_shipping_fee")
    .eq("id", workspaceId)
    .maybeSingle();
  throwQueryError(result.error);
  if (!result.data) throw new Error("المساحة غير موجودة");
  return {
    system: result.data.system as System,
    defaultShippingFee:
      result.data.default_shipping_fee == null ? null : Number(result.data.default_shipping_fee),
  };
}

function uniquePhones(values: Array<string | null | undefined>): string[] {
  return [
    ...new Set(
      values
        .filter((value): value is string => typeof value === "string")
        .map(normalizePhoneDigits)
        .filter((phone) => phone.length >= 3),
    ),
  ];
}

function messagesByConversation(messages: MessageRow[]): Map<string, MessageRow[]> {
  const grouped = new Map<string, MessageRow[]>();
  for (const message of messages) {
    const list = grouped.get(message.conversation_id) ?? [];
    list.push(message);
    grouped.set(message.conversation_id, list);
  }
  for (const list of grouped.values()) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at));
  }
  return grouped;
}

export async function searchCustomersByConversation(
  db: Db,
  workspaceId: string,
  rawQuery: string,
): Promise<{ customerIds: string[]; matchedByMessageIds: string[] }> {
  const { system } = await getWorkspaceScope(db, workspaceId);
  const customerResult = await db
    .from("customers")
    .select("id,name,email,phone,alternate_phone")
    .eq("workspace_id", workspaceId)
    .eq("system", system)
    .order("updated_at", { ascending: false })
    .limit(500);
  throwQueryError(customerResult.error);
  const customers = (customerResult.data ?? []) as CustomerRow[];
  if (customers.length === 0) return { customerIds: [], matchedByMessageIds: [] };

  const conversationResult = await db
    .from("conversations")
    .select("id,customer_id,updated_at")
    .eq("workspace_id", workspaceId)
    .eq("system", system)
    .in(
      "customer_id",
      customers.map((customer) => customer.id),
    )
    .order("updated_at", { ascending: false })
    .limit(5000);
  throwQueryError(conversationResult.error);
  const conversations = (conversationResult.data ?? []) as ConversationRow[];
  const conversationIds = conversations.map((conversation) => conversation.id);

  let messages: MessageRow[] = [];
  if (conversationIds.length > 0) {
    const messageResult = await db
      .from("messages")
      .select("id,conversation_id,body,direction,created_at")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .in("conversation_id", conversationIds)
      .in("direction", ["inbound", "outbound"])
      .order("created_at", { ascending: false })
      .limit(4000);
    throwQueryError(messageResult.error);
    messages = (messageResult.data ?? []) as MessageRow[];
  }

  const byConversation = messagesByConversation(messages);
  const customerIds: string[] = [];
  const matchedByMessageIds: string[] = [];
  for (const customer of customers) {
    const customerMessages = conversations
      .filter((conversation) => conversation.customer_id === customer.id)
      .flatMap((conversation) => byConversation.get(conversation.id) ?? []);
    const messageBodies = customerMessages
      .map((message) => nonEmptyText(message.body))
      .filter(Boolean);
    const conversationPhones = conversations
      .filter((conversation) => conversation.customer_id === customer.id)
      .flatMap((conversation) =>
        extractPhonesFromConversationMessages(byConversation.get(conversation.id) ?? []),
      );
    const input = {
      name: customer.name,
      email: customer.email,
      phone: customer.phone,
      alternatePhone: customer.alternate_phone,
      messageBodies,
      conversationPhones: [...new Set(conversationPhones)],
    };
    if (matchesCustomerConversationQuery(input, rawQuery)) customerIds.push(customer.id);

    const matchedByConversation = matchesCustomerConversationQuery(
      {
        name: null,
        email: null,
        phone: null,
        alternatePhone: null,
        messageBodies,
        conversationPhones: input.conversationPhones,
      },
      rawQuery,
    );
    if (matchedByConversation) matchedByMessageIds.push(customer.id);
  }
  return { customerIds, matchedByMessageIds };
}

async function loadActiveOrders(
  adminDb: Db,
  workspaceId: string,
  system: System,
): Promise<DuplicateOrder[]> {
  const rows: DuplicateOrder[] = [];
  for (let offset = 0; ; offset += 1000) {
    const result = await adminDb
      .from("orders")
      .select(
        "id,reference,status,total,currency,created_at,is_active,customer_id,conversation_id,phone",
      )
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .range(offset, offset + 999);
    throwQueryError(result.error);
    const page = (result.data ?? []) as DuplicateOrder[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows;
}

export async function createOrderFromCustomerConversation(params: {
  userDb: Db;
  adminDb: Db;
  workspaceId: string;
  customerId: string;
  allowDuplicate?: boolean;
}): Promise<
  | {
      status: "duplicate_found";
      existingOrder: {
        id: string;
        reference: string | null;
        status: string;
        total: number | null;
        currency: string;
        createdAt: string;
        matchReason: "conversation" | "customer" | "phone";
      };
    }
  | {
      status: "created";
      summaryMessage: string;
      createdOrder: {
        id: string;
        reference: string;
        customerId: string;
        conversationId: string | null;
        total: number | null;
      };
    }
> {
  const { system, defaultShippingFee } = await getWorkspaceScope(params.userDb, params.workspaceId);
  const customerResult = await params.userDb
    .from("customers")
    .select(
      "id,name,phone,alternate_phone,email,address,city,governorate,landmark,notes,workspace_id,system",
    )
    .eq("id", params.customerId)
    .eq("workspace_id", params.workspaceId)
    .eq("system", system)
    .maybeSingle();
  throwQueryError(customerResult.error);
  const customer = customerResult.data as CustomerRow | null;
  if (!customer) throw new Error("العميل غير موجود في هذه المساحة");

  const conversationsResult = await params.userDb
    .from("conversations")
    .select("id,customer_id,updated_at")
    .eq("workspace_id", params.workspaceId)
    .eq("system", system)
    .eq("customer_id", params.customerId)
    .order("updated_at", { ascending: false })
    .limit(5000);
  throwQueryError(conversationsResult.error);
  const conversations = (conversationsResult.data ?? []) as ConversationRow[];
  const conversationIds = conversations.map((conversation) => conversation.id);

  let messages: MessageRow[] = [];
  if (conversationIds.length > 0) {
    const messageResult = await params.userDb
      .from("messages")
      .select("id,conversation_id,body,direction,created_at")
      .eq("workspace_id", params.workspaceId)
      .eq("system", system)
      .in("conversation_id", conversationIds)
      .in("direction", ["inbound", "outbound"])
      .order("created_at", { ascending: false })
      .limit(300);
    throwQueryError(messageResult.error);
    messages = (messageResult.data ?? []) as MessageRow[];
  }
  const usableMessages = messages.filter((message) => nonEmptyText(message.body));
  const chronologicalMessages = [...usableMessages].sort((a, b) =>
    a.created_at.localeCompare(b.created_at),
  );
  const conversationPhones = conversations.flatMap((conversation) =>
    extractPhonesFromConversationMessages(
      chronologicalMessages.filter((message) => message.conversation_id === conversation.id),
    ),
  );
  const phoneCandidates = uniquePhones([
    customer.phone,
    customer.alternate_phone,
    ...conversationPhones,
  ]);

  // This scoped, paginated read happens before AI billing and before any order/item write.
  const activeOrders = await loadActiveOrders(params.adminDb, params.workspaceId, system);
  const duplicate = findDuplicateOrderMatch(activeOrders, {
    customerId: params.customerId,
    conversationIds,
    phones: phoneCandidates,
  });
  if (duplicate && params.allowDuplicate !== true) {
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
  }

  if (usableMessages.length === 0) {
    throw new Error("لا توجد محادثات كافية لهذا العميل لاستخراج بيانات الطلب");
  }
  const transcript = chronologicalMessages
    .map(
      (message) =>
        `${message.direction === "inbound" ? "العميل" : "المتجر"}: ${nonEmptyText(message.body)}`,
    )
    .join("\n");
  const latestMessageId = chronologicalMessages.at(-1)?.id;
  if (!latestMessageId) throw new Error("لا توجد محادثات كافية لهذا العميل لاستخراج بيانات الطلب");

  const [productsResult, variantsResult, regionsResult] = await Promise.all([
    params.userDb
      .from("catalog_items")
      .select("id,name,price")
      .eq("workspace_id", params.workspaceId)
      .eq("system", system)
      .eq("status", "active")
      .order("name", { ascending: true })
      .limit(2000),
    params.userDb
      .from("item_variants")
      .select("id,item_id,name,price,status")
      .eq("workspace_id", params.workspaceId)
      .eq("system", system)
      .eq("status", "active")
      .order("created_at", { ascending: true })
      .limit(5000),
    params.userDb
      .from("shipping_regions")
      .select("id,name,price")
      .eq("workspace_id", params.workspaceId)
      .eq("system", system)
      .order("name", { ascending: true })
      .limit(1000),
  ]);
  throwQueryError(productsResult.error);
  throwQueryError(variantsResult.error);
  throwQueryError(regionsResult.error);

  const products = (
    (productsResult.data ?? []) as Array<{
      id: string;
      name: string;
      price: number | null;
    }>
  ).map((product) => ({
    ...product,
    price: product.price === null ? null : Number(product.price),
    variants: (
      (variantsResult.data ?? []) as Array<{
        id: string;
        item_id: string;
        name: string;
        price: number | null;
      }>
    )
      .filter((variant) => variant.item_id === product.id)
      .map((variant) => ({
        id: variant.id,
        name: variant.name,
        price: variant.price === null ? null : Number(variant.price),
      })),
  })) satisfies ConversationOrderProduct[];
  const regions = (
    (regionsResult.data ?? []) as Array<{
      id: string;
      name: string;
      price: number;
    }>
  ).map((region) => ({ ...region, price: Number(region.price) }));

  const [{ resolveAi }, { billedAiCall }] = await Promise.all([
    import("@/core/ai/lovable.server"),
    import("./billing.server"),
  ]);
  const provider = await resolveAi();
  if (!provider) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const instructions = buildConversationOrderPrompt({
    transcript,
    products,
    regions,
    defaultShippingFee,
    customerName: customer.name,
    customerPhone: customer.phone,
  });
  const aiResult = await billedAiCall(
    { workspace_id: params.workspaceId, system },
    {
      operation: "customer_conversation_order",
      key: `customer_conv_order:${params.workspaceId}:${params.customerId}:${latestMessageId}:${params.allowDuplicate ? "dup" : "new"}`,
      estInputTokens: 7000,
      estOutputTokens: 1400,
      target: { provider: provider.provider, model: provider.model },
    },
    async () => {
      const response = streamText({
        model: provider.client.responses(provider.model),
        instructions,
        prompt: "أخرج بيانات الطلب من سجل المحادثة في JSON فقط وفق المخطط الوارد في التعليمات.",
        maxRetries: 0,
        providerOptions:
          provider.provider === "lovable"
            ? ({ openai: { store: false, forceReasoning: true, reasoningEffort: "low" } } as any)
            : ({ openai: { store: false } } as any),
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
  const productById = new Map(products.map((product) => [product.id, product]));
  const variantById = new Map(
    (
      (variantsResult.data ?? []) as Array<{
        id: string;
        item_id: string;
        name: string;
        price: number | null;
      }>
    ).map((variant) => [variant.id, variant]),
  );
  const lines = (extracted.items ?? []).map((line) => {
    const product = line.itemId ? productById.get(line.itemId) : undefined;
    const candidateVariant = line.variantId ? variantById.get(line.variantId) : undefined;
    const variant =
      product && candidateVariant?.item_id === product.id ? candidateVariant : undefined;
    const quantity =
      typeof line.quantity === "number" && Number.isFinite(line.quantity) && line.quantity > 0
        ? line.quantity
        : 1;
    const extractedPrice =
      typeof line.unitPrice === "number" && Number.isFinite(line.unitPrice) ? line.unitPrice : null;
    const unitPrice =
      extractedPrice ??
      (variant?.price == null ? null : Number(variant.price)) ??
      (product?.price == null ? null : Number(product.price));
    return {
      item_id: product?.id ?? null,
      variant_id: variant?.id ?? null,
      item_name:
        product?.name || nonEmptyText(line.itemName) || nonEmptyText(line.variantName) || "منتج",
      quantity,
      unit_price: unitPrice,
      total_price:
        unitPrice === null ? null : Math.round((unitPrice * quantity + Number.EPSILON) * 100) / 100,
      notes: nonEmptyText(line.notes) || null,
    };
  });
  const allItemsPriced = lines.length > 0 && lines.every((line) => line.unit_price !== null);
  const subtotal = allItemsPriced
    ? Math.round(
        (lines.reduce((sum, line) => sum + (line.total_price ?? 0), 0) + Number.EPSILON) * 100,
      ) / 100
    : null;
  const shippingAmount = extracted.shippingAmount ?? defaultShippingFee;
  const discountAmount = extracted.discountAmount ?? 0;
  const total =
    allItemsPriced && subtotal !== null && shippingAmount !== null
      ? Math.round(
          (Math.max(0, subtotal + shippingAmount - discountAmount) + Number.EPSILON) * 100,
        ) / 100
      : (extracted.total ?? null);

  const orderId = crypto.randomUUID();
  const reference = orderId.replace(/-/g, "").slice(0, 8).toUpperCase();
  const latestConversation = conversations[0] ?? null;
  const orderResult = await params.adminDb
    .from("orders")
    .insert({
      id: orderId,
      workspace_id: params.workspaceId,
      system,
      customer_id: params.customerId,
      conversation_id: latestConversation?.id ?? null,
      reference,
      total,
      subtotal,
      shipping_amount: shippingAmount,
      discount_amount: discountAmount,
      currency: "EGP",
      status: "pending",
      status_source: "manual",
      is_active: true,
      recipient_name: nonEmptyText(extracted.recipientName) || customer.name || null,
      phone:
        nonEmptyText(extracted.phone) ||
        customer.phone ||
        customer.alternate_phone ||
        conversationPhones[0] ||
        null,
      shipping_address: nonEmptyText(extracted.shippingAddress) || customer.address || null,
      shipping_city:
        nonEmptyText(extracted.shippingCity) || customer.city || customer.governorate || null,
      notes: nonEmptyText(extracted.notes) || null,
    })
    .select("id,reference,customer_id,conversation_id,total")
    .single();
  throwQueryError(orderResult.error);
  if (!orderResult.data) throw new Error("تعذر إنشاء الطلب");

  if (lines.length > 0) {
    const orderItemsResult = await params.adminDb.from("order_items").insert(
      lines.map((line) => ({
        ...line,
        order_id: orderId,
        workspace_id: params.workspaceId,
        system,
      })),
    );
    if (orderItemsResult.error) {
      const rollback = await params.adminDb
        .from("orders")
        .delete()
        .eq("id", orderId)
        .eq("workspace_id", params.workspaceId)
        .eq("system", system);
      if (rollback.error) {
        throw new Error(
          `${orderItemsResult.error.message}; وتعذر التراجع عن الطلب: ${rollback.error.message}`,
        );
      }
      throw new Error(orderItemsResult.error.message);
    }
  }

  let conversationLinkWarning = false;
  if (latestConversation) {
    const firstLinkedItem = lines.find((line) => line.item_id !== null)?.item_id;
    const linkResult = await params.adminDb
      .from("conversations")
      .update({
        order_id: orderId,
        ...(firstLinkedItem ? { item_id: firstLinkedItem } : {}),
      })
      .eq("id", latestConversation.id)
      .eq("workspace_id", params.workspaceId)
      .eq("system", system);
    conversationLinkWarning = Boolean(linkResult.error);
  }

  const saved = [
    `المرجع: ${reference}`,
    `العميل: ${customer.name}`,
    lines.length > 0 ? `عدد البنود: ${lines.length}` : null,
    total !== null ? `الإجمالي: ${total} EGP` : "الإجمالي غير محدد",
  ].filter((value): value is string => value !== null);
  return {
    status: "created",
    summaryMessage: `تم إنشاء الطلب بنجاح. ${saved.join("، ")}.${conversationLinkWarning ? " تعذر ربط أحدث محادثة بالطلب تلقائياً." : ""}`,
    createdOrder: {
      id: orderId,
      reference,
      customerId: params.customerId,
      conversationId: latestConversation?.id ?? null,
      total,
    },
  };
}
