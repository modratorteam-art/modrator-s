import { streamText } from "ai";
import { extractJson } from "@/core/ai/json";
import {
  buildAssistantExtractionPrompt,
  findMatchingShippingRegion,
  findMatchingVariantByName,
  parseAssistantPlanFlexible,
  parseExtendedAssistantPlanFlexible,
  safeAppendInstruction,
  type AssistantDistributionPlan,
  type AssistantProductSnapshot,
  type AssistantShippingRegionSnapshot,
  type AssistantStoreContext,
  type AssistantVariantSnapshot,
  type CatalogAction,
  type ExtendedAssistantPlan,
  type ExtractedInstructionRule,
  type InstructionDistributionPreview,
  type ShippingAction,
} from "@/core/defined-cards/assistant";
import { isValidCardId, getCardDefinition } from "@/core/defined-cards/registry";
import type { CardId, StoreCardContent } from "@/core/defined-cards/types";
import { getOrSeedStoreCards, updateStoreCard } from "./defined-cards.server";

type AiScope = { workspace_id: string; system: null };
type AssistantDb = Parameters<typeof applyInstructionDistribution>[0];
type AssistantRegionRow = { id: string; name: string; price: number };
type AssistantProductRow = {
  id: string;
  name: string;
  price: number | null;
  description: string | null;
};
type AssistantVariantRow = {
  id: string;
  item_id: string;
  name: string;
  price: number | null;
  notes: string | null;
};

function hashOfText(text: string): string {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function parseAssistantPlan(text: string): AssistantDistributionPlan {
  let raw: unknown;
  try {
    raw = extractJson(text);
  } catch (error) {
    console.warn("[defined-cards][ai-validation]", {
      node: "A02",
      reason: "INVALID_JSON",
      rawSnippet: text.slice(0, 300),
    });
    throw error;
  }
  const parsed = parseAssistantPlanFlexible(raw);
  if (parsed.droppedCount > 0)
    console.warn("[defined-cards][ai-validation]", {
      node: "A02",
      reason: "FILTERED_INVALID_RULES",
      droppedCount: parsed.droppedCount,
      issues: parsed.issues.slice(0, 10),
    });
  return { rules: parsed.rules.filter((rule) => isValidCardId(rule.cardId)) };
}

async function loadAssistantStoreContext(
  db: AssistantDb,
  workspaceId: string,
): Promise<{ system: string; context: AssistantStoreContext }> {
  const workspaceResult = await db
    .from("workspaces")
    .select("system, default_shipping_fee")
    .eq("id", workspaceId)
    .single();
  if (workspaceResult.error) throw new Error(workspaceResult.error.message);
  if (!workspaceResult.data) throw new Error("تعذر العثور على مساحة العمل");
  const system = workspaceResult.data.system as string;
  const [regionsResult, productsResult, variantsResult] = await Promise.all([
    db
      .from("shipping_regions")
      .select("id, name, price")
      .eq("workspace_id", workspaceId)
      .order("name")
      .limit(1000),
    db
      .from("catalog_items")
      .select("id, name, price, description")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .order("name")
      .limit(500),
    db
      .from("item_variants")
      .select("id, item_id, name, price, notes")
      .eq("workspace_id", workspaceId)
      .eq("system", system)
      .order("created_at")
      .limit(2000),
  ]);
  if (regionsResult.error) throw new Error(regionsResult.error.message);
  if (productsResult.error) throw new Error(productsResult.error.message);
  if (variantsResult.error) throw new Error(variantsResult.error.message);

  const regions: AssistantShippingRegionSnapshot[] = (regionsResult.data ?? []).map(
    (row: AssistantRegionRow) => ({
      id: row.id,
      name: row.name,
      price: Number(row.price),
    }),
  );
  const variantsByItem = new Map<string, AssistantVariantSnapshot[]>();
  for (const row of (variantsResult.data ?? []) as AssistantVariantRow[]) {
    const variants = variantsByItem.get(row.item_id) ?? [];
    variants.push({
      id: row.id,
      itemId: row.item_id,
      name: row.name,
      price: row.price,
      notes: row.notes,
    });
    variantsByItem.set(row.item_id, variants);
  }
  const products: AssistantProductSnapshot[] = (productsResult.data ?? []).map(
    (row: AssistantProductRow) => ({
      id: row.id,
      name: row.name,
      price: row.price,
      description: row.description,
      variants: variantsByItem.get(row.id) ?? [],
    }),
  );
  return {
    system,
    context: {
      defaultShippingFee: workspaceResult.data.default_shipping_fee,
      regions,
      products,
    },
  };
}

async function extractExtendedMerchantPlan(
  scope: AiScope,
  merchantText: string,
  storeContext: AssistantStoreContext,
): Promise<ExtendedAssistantPlan> {
  const source = merchantText.trim();
  if (!source) throw new Error("اكتب تعليمات التاجر أولاً");
  const [{ resolveAi }, { billedAiCall }] = await Promise.all([
    import("@/core/ai/lovable.server"),
    import("./billing.server"),
  ]);
  const provider = await resolveAi();
  if (!provider) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const result = await billedAiCall(
    scope,
    {
      operation: "defined_cards_instructions_distribution",
      key: `cards_distribute:${scope.workspace_id}:${hashOfText(source)}`,
      estInputTokens: 4500,
      estOutputTokens: 1600,
      target: { provider: provider.provider, model: provider.model },
    },
    async () => {
      const response = streamText({
        model: provider.client.responses(provider.model),
        instructions: buildAssistantExtractionPrompt(storeContext),
        prompt: `تعليمات التاجر المراد تطبيقها مباشرة:\n${source}`,
        maxRetries: 0,
        providerOptions:
          provider.provider === "lovable"
            ? ({ openai: { store: false, forceReasoning: true, reasoningEffort: "low" } } as any)
            : ({ openai: { store: false } } as any),
      });
      const text = (await response.text).trim();
      const usage = await Promise.resolve(response.usage).catch(() => null);
      return {
        text,
        usage: {
          model: provider.model,
          inputTokens: usage?.inputTokens ?? null,
          outputTokens: usage?.outputTokens ?? null,
        },
      };
    },
    (value) => value.usage,
  );
  let raw: unknown;
  try {
    raw = extractJson(result.text);
  } catch (error) {
    console.warn("[defined-cards][ai-validation]", {
      node: "A02",
      reason: "INVALID_JSON",
      rawSnippet: result.text.slice(0, 300),
    });
    throw error;
  }
  const plan = parseExtendedAssistantPlanFlexible(raw);
  if (plan.droppedCount > 0) {
    console.warn("[defined-cards][ai-validation]", {
      node: "A02",
      reason: "FILTERED_INVALID_ACTIONS",
      droppedCount: plan.droppedCount,
      issues: plan.issues.slice(0, 10),
    });
  }
  return plan;
}

export async function extractMerchantInstructions(
  scope: AiScope,
  merchantText: string,
): Promise<AssistantDistributionPlan> {
  const plan = await extractExtendedMerchantPlan(scope, merchantText, {
    defaultShippingFee: null,
    regions: [],
    products: [],
  });
  return { rules: plan.rules };
}

function previewRule(
  card: StoreCardContent,
  rule: ExtractedInstructionRule,
): InstructionDistributionPreview {
  const result = safeAppendInstruction(card.instructions, rule.rule);
  return {
    cardId: card.cardId,
    cardTitle: getCardDefinition(card.cardId).nameAr,
    originalInstructions: card.instructions,
    newRule: rule.rule,
    reason: rule.reason,
    previewInstructions: result.updatedText,
    isAppended: result.isAppended,
    ...(result.reason ? { skipReason: result.reason } : {}),
  };
}

export async function previewInstructionDistribution(
  db: any,
  workspaceId: string,
  plan: AssistantDistributionPlan,
): Promise<InstructionDistributionPreview[]> {
  const cards = await getOrSeedStoreCards(db, workspaceId);
  const byId = new Map<CardId, StoreCardContent>(cards.map((card) => [card.cardId, card]));
  return plan.rules.flatMap((rule) => {
    const card = byId.get(rule.cardId);
    return card ? [previewRule(card, rule)] : [];
  });
}

export async function applyInstructionDistribution(
  db: any,
  workspaceId: string,
  items: Array<{ cardId: string; rule: string }>,
): Promise<{ updatedCards: StoreCardContent[]; skipped: InstructionDistributionPreview[] }> {
  const cards = await getOrSeedStoreCards(db, workspaceId);
  const byId = new Map<CardId, StoreCardContent>(cards.map((card) => [card.cardId, card]));
  const updatedCards: StoreCardContent[] = [];
  const skipped: InstructionDistributionPreview[] = [];
  for (const item of items) {
    if (!isValidCardId(item.cardId)) continue;
    const cardId = item.cardId as CardId;
    const card = byId.get(cardId);
    if (!card) continue;
    const result = safeAppendInstruction(card.instructions, item.rule);
    const preview: InstructionDistributionPreview = {
      cardId,
      cardTitle: getCardDefinition(cardId).nameAr,
      originalInstructions: card.instructions,
      newRule: item.rule,
      reason: "تم اعتماد القاعدة من المعاينة",
      previewInstructions: result.updatedText,
      isAppended: result.isAppended,
      ...(result.reason ? { skipReason: result.reason } : {}),
    };
    if (!result.isAppended) {
      skipped.push(preview);
      continue;
    }
    const updated = await updateStoreCard(db, workspaceId, cardId, {
      instructions: result.updatedText,
    });
    byId.set(cardId, updated);
    updatedCards.push(updated);
  }
  return { updatedCards, skipped };
}

interface SkippedAction {
  action: ShippingAction | CatalogAction;
  reason: string;
}

async function applyShippingActions(
  db: AssistantDb,
  workspaceId: string,
  system: string,
  storeContext: AssistantStoreContext,
  actions: ShippingAction[],
) {
  const regions = [...storeContext.regions];
  const addedRegions: AssistantShippingRegionSnapshot[] = [];
  const updatedRegions: AssistantShippingRegionSnapshot[] = [];
  const skippedShipping: Array<{ action: ShippingAction; reason: string }> = [];
  let defaultFeeUpdated: number | null = null;
  for (const action of actions) {
    if (action.type === "create_region") {
      if (findMatchingShippingRegion(regions, null, action.name)) {
        skippedShipping.push({ action, reason: "المنطقة مسجلة بالفعل" });
        continue;
      }
      const result = await db
        .from("shipping_regions")
        .insert({
          workspace_id: workspaceId,
          system,
          name: action.name.trim(),
          price: action.price,
        })
        .select("id, name, price")
        .single();
      if (result.error?.code === "23505") {
        skippedShipping.push({ action, reason: "المنطقة مسجلة بالفعل" });
        continue;
      }
      if (result.error) throw new Error(result.error.message);
      const added = {
        id: result.data.id,
        name: result.data.name,
        price: Number(result.data.price),
      };
      regions.push(added);
      addedRegions.push(added);
      continue;
    }
    if (action.type === "update_region_price") {
      const existing = findMatchingShippingRegion(regions, action.regionId, action.name);
      if (!existing) {
        skippedShipping.push({ action, reason: "المنطقة غير موجودة" });
        continue;
      }
      if (existing.price === action.price) {
        skippedShipping.push({ action, reason: "السعر مطابق بالفعل" });
        continue;
      }
      const result = await db
        .from("shipping_regions")
        .update({ price: action.price })
        .eq("id", existing.id)
        .eq("workspace_id", workspaceId);
      if (result.error) throw new Error(result.error.message);
      const updated = { ...existing, price: action.price };
      const index = regions.findIndex((region) => region.id === existing.id);
      if (index >= 0) regions[index] = updated;
      updatedRegions.push(updated);
      continue;
    }
    if (storeContext.defaultShippingFee === action.price) {
      skippedShipping.push({ action, reason: "سعر الشحن الافتراضي مطابق بالفعل" });
      continue;
    }
    const result = await db
      .from("workspaces")
      .update({ default_shipping_fee: action.price })
      .eq("id", workspaceId);
    if (result.error) throw new Error(result.error.message);
    storeContext.defaultShippingFee = action.price;
    defaultFeeUpdated = action.price;
  }
  return { addedRegions, updatedRegions, defaultFeeUpdated, skippedShipping };
}

async function applyCatalogActions(
  db: AssistantDb,
  workspaceId: string,
  system: string,
  storeContext: AssistantStoreContext,
  actions: CatalogAction[],
) {
  const productsById = new Map<string, AssistantProductSnapshot>(
    storeContext.products.map((product) => [
      product.id,
      { ...product, variants: [...product.variants] },
    ]),
  );
  const updatedDescriptions: Array<{ itemId: string; name: string }> = [];
  const updatedProductPrices: Array<{ itemId: string; name: string; price: number }> = [];
  const createdVariants: AssistantVariantSnapshot[] = [];
  const updatedVariants: AssistantVariantSnapshot[] = [];
  const skippedCatalog: Array<{ action: CatalogAction; reason: string }> = [];
  for (const action of actions) {
    const product = productsById.get(action.itemId);
    if (!product) {
      skippedCatalog.push({ action, reason: "المنتج غير موجود (ممنوع إنشاء منتجات جديدة)" });
      continue;
    }
    if (action.type === "append_product_description") {
      const result = safeAppendInstruction(product.description ?? "", action.text);
      if (!result.isAppended) {
        skippedCatalog.push({ action, reason: result.reason ?? "الوصف موجود بالفعل" });
        continue;
      }
      const update = await db
        .from("catalog_items")
        .update({ description: result.updatedText })
        .eq("id", product.id)
        .eq("workspace_id", workspaceId)
        .eq("system", system);
      if (update.error) throw new Error(update.error.message);
      product.description = result.updatedText;
      updatedDescriptions.push({ itemId: product.id, name: product.name });
      continue;
    }
    if (action.type === "update_product_price") {
      if (product.price === action.price) {
        skippedCatalog.push({ action, reason: "السعر مطابق بالفعل" });
        continue;
      }
      const update = await db
        .from("catalog_items")
        .update({ price: action.price })
        .eq("id", product.id)
        .eq("workspace_id", workspaceId)
        .eq("system", system);
      if (update.error) throw new Error(update.error.message);
      product.price = action.price;
      updatedProductPrices.push({ itemId: product.id, name: product.name, price: action.price });
      continue;
    }
    if (action.type === "create_variant") {
      if (findMatchingVariantByName(product.variants, action.name)) {
        skippedCatalog.push({ action, reason: "المتغير موجود بالفعل لهذا المنتج" });
        continue;
      }
      const inserted = await db
        .from("item_variants")
        .insert({
          workspace_id: workspaceId,
          system,
          item_id: product.id,
          name: action.name.trim(),
          price: action.price,
          notes: action.notes?.trim() || null,
          attributes: {},
        })
        .select("id, item_id, name, price, notes")
        .single();
      if (inserted.error) throw new Error(inserted.error.message);
      const variant: AssistantVariantSnapshot = {
        id: inserted.data.id,
        itemId: inserted.data.item_id,
        name: inserted.data.name,
        price: inserted.data.price,
        notes: inserted.data.notes,
      };
      product.variants.push(variant);
      createdVariants.push(variant);
      continue;
    }
    const variant = product.variants.find((item) => item.id === action.variantId);
    if (!variant) {
      skippedCatalog.push({ action, reason: "المتغير غير موجود لهذا المنتج" });
      continue;
    }
    const patch: { name?: string; price?: number; notes?: string } = {};
    if (action.name !== null && action.name.trim() && action.name.trim() !== variant.name) {
      const collision = product.variants.some(
        (item) =>
          item.id !== variant.id && findMatchingVariantByName([item], action.name ?? "") !== null,
      );
      if (collision) {
        skippedCatalog.push({ action, reason: "المتغير موجود بالفعل لهذا المنتج" });
        continue;
      }
      patch.name = action.name.trim();
    }
    if (action.price !== null && action.price !== variant.price) patch.price = action.price;
    if (action.notes !== null && action.notes.trim()) {
      const appended = safeAppendInstruction(variant.notes ?? "", action.notes);
      if (appended.isAppended) patch.notes = appended.updatedText;
    }
    if (Object.keys(patch).length === 0) {
      skippedCatalog.push({ action, reason: "لا توجد تغييرات جديدة للمتغير" });
      continue;
    }
    const update = await db
      .from("item_variants")
      .update(patch)
      .eq("id", variant.id)
      .eq("item_id", product.id)
      .eq("workspace_id", workspaceId)
      .eq("system", system);
    if (update.error) throw new Error(update.error.message);
    const updated: AssistantVariantSnapshot = { ...variant, ...patch };
    const variantIndex = product.variants.findIndex((item) => item.id === variant.id);
    if (variantIndex >= 0) product.variants[variantIndex] = updated;
    updatedVariants.push(updated);
  }
  return {
    updatedDescriptions,
    updatedProductPrices,
    createdVariants,
    updatedVariants,
    skippedCatalog,
  };
}

export async function distributeAndApplyMerchantInstructions(
  db: any,
  scope: AiScope,
  merchantText: string,
): Promise<{
  updatedCards: StoreCardContent[];
  skipped: InstructionDistributionPreview[];
  summaryMessage: string;
  shipping: Awaited<ReturnType<typeof applyShippingActions>>;
  catalog: Awaited<ReturnType<typeof applyCatalogActions>>;
  rejectedRequests: ExtendedAssistantPlan["rejectedRequests"];
}> {
  const { system, context } = await loadAssistantStoreContext(db, scope.workspace_id);
  const plan = await extractExtendedMerchantPlan(scope, merchantText, context);
  const { updatedCards, skipped } = await applyInstructionDistribution(
    db,
    scope.workspace_id,
    plan.rules.map((rule) => ({ cardId: rule.cardId, rule: rule.rule })),
  );
  const shipping = await applyShippingActions(
    db,
    scope.workspace_id,
    system,
    context,
    plan.shippingActions,
  );
  const catalog = await applyCatalogActions(
    db,
    scope.workspace_id,
    system,
    context,
    plan.catalogActions,
  );
  const summaryParts: string[] = [];
  if (updatedCards.length > 0) {
    summaryParts.push(
      `تم تحديث البطاقات: ${updatedCards.map((card) => getCardDefinition(card.cardId).nameAr).join("، ")}`,
    );
  }
  if (shipping.addedRegions.length > 0)
    summaryParts.push(
      `مناطق الشحن المضافة: ${shipping.addedRegions.map((region) => region.name).join("، ")}`,
    );
  if (shipping.updatedRegions.length > 0)
    summaryParts.push(
      `مناطق الشحن المعدّلة: ${shipping.updatedRegions.map((region) => region.name).join("، ")}`,
    );
  if (shipping.defaultFeeUpdated !== null)
    summaryParts.push(`تم تحديث سعر الشحن الافتراضي إلى ${shipping.defaultFeeUpdated}`);
  if (catalog.updatedDescriptions.length > 0)
    summaryParts.push(
      `تم تحديث وصف المنتجات: ${catalog.updatedDescriptions.map((product) => product.name).join("، ")}`,
    );
  if (catalog.updatedProductPrices.length > 0)
    summaryParts.push(
      `تم تحديث أسعار المنتجات: ${catalog.updatedProductPrices.map((product) => `${product.name} (${product.price})`).join("، ")}`,
    );
  if (catalog.createdVariants.length > 0)
    summaryParts.push(
      `المتغيرات المضافة: ${catalog.createdVariants.map((variant) => variant.name).join("، ")}`,
    );
  if (catalog.updatedVariants.length > 0)
    summaryParts.push(
      `المتغيرات المعدّلة: ${catalog.updatedVariants.map((variant) => variant.name).join("، ")}`,
    );
  const skippedDetails = [
    ...skipped.map((item) => `${item.cardTitle}: ${item.skipReason ?? "توجيه مسجل مسبقاً"}`),
    ...shipping.skippedShipping.map((item) => `${item.action.type}: ${item.reason}`),
    ...catalog.skippedCatalog.map((item) => `${item.action.type}: ${item.reason}`),
    ...plan.issues,
    ...plan.rejectedRequests.map((request) => request.detail),
  ];
  if (skippedDetails.length > 0) summaryParts.push(`تم تخطي/رفض: ${skippedDetails.join("؛ ")}`);
  const summaryMessage =
    summaryParts.length > 0
      ? summaryParts.join(". ")
      : "لم يتم تطبيق أي إضافات جديدة (التوجيه مسجل مسبقاً أو غير مطابق).";
  return {
    updatedCards,
    skipped,
    summaryMessage,
    shipping,
    catalog,
    rejectedRequests: plan.rejectedRequests,
  };
}
