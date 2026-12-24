import { getCardDefinition } from "@/core/defined-cards/registry";
import { ASSISTANT_EXTRACTION_PROMPT } from "@/core/defined-cards/assistant";
import {
  DECISION_PROMPT_TEMPLATE,
  DRAFT_PROMPT_TEMPLATE,
  DRAFT_RULES,
  buildClassifierInstructions,
  buildDecisionInstructions,
  buildDraftBaseInstructions,
  buildPlannerInstructions,
} from "@/core/defined-cards/prompts";
import { FACTS_GUARD } from "@/core/runtime/instructions";
import { resolveAi } from "@/core/ai/lovable.server";
import { getOrSeedStoreCards } from "./defined-cards.server";

export async function getWorkspaceArchitectureSnapshot(db: any, workspaceId: string) {
  const workspace = await db.from("workspaces").select("auto_reply_enabled,system").eq("id", workspaceId).maybeSingle();
  if (workspace.error) throw new Error(workspace.error.message);
  if (!workspace.data) throw new Error("مساحة العمل غير موجودة");
  const [cards, products, productCount, regions, ai] = await Promise.all([
    getOrSeedStoreCards(db, workspaceId),
    db.from("catalog_items").select("id,name").eq("workspace_id", workspaceId).eq("status", "active").order("name").limit(200),
    db.from("catalog_items").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("status", "active"),
    db.from("shipping_regions").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId),
    resolveAi().catch(() => null),
  ]);
  if (products.error) throw new Error(products.error.message);
  if (productCount.error) throw new Error(productCount.error.message);
  if (regions.error) throw new Error(regions.error.message);
  const catalogProducts = (products.data ?? []).map((row: { id?: unknown; name?: unknown }) => ({ id: typeof row.id === "string" ? row.id : "", name: typeof row.name === "string" ? row.name : "" })).filter((product: { id: string; name: string }) => product.id && product.name);
  const receptionCardInstructions = cards.find((card) => card.cardId === "card_customer_reception" && card.isActive)?.instructions ?? "";
  const primary = cards.find((card) => card.cardId === "card_customer_reception" && card.isActive) ?? cards.find((card) => card.isActive);
  const helperCards = cards.filter((card) => card.isActive && card.cardId !== primary?.cardId).slice(0, 3).map((card) => ({ id: card.cardId, nameAr: getCardDefinition(card.cardId).nameAr, description: getCardDefinition(card.cardId).description }));
  return {
    autoReplyEnabled: Boolean(workspace.data.auto_reply_enabled), system: workspace.data.system as string,
    productCount: productCount.count ?? catalogProducts.length, regionCount: regions.count ?? 0,
    aiProvider: ai?.provider ?? null, aiModel: ai?.model ?? null,
    cards: cards.map((card) => ({ cardId: card.cardId, nameAr: getCardDefinition(card.cardId).nameAr, description: getCardDefinition(card.cardId).description, isActive: card.isActive, hasContent: Boolean(card.instructions.trim()), instructionLength: card.instructions.length })),
    livePrompts: {
      classifier: buildClassifierInstructions(catalogProducts, receptionCardInstructions),
      planner: buildPlannerInstructions({ primaryIntent: "purchase_intent", primaryCardNameAr: primary ? getCardDefinition(primary.cardId).nameAr : "البطاقة الأساسية", primaryCardInstructions: primary?.instructions ?? "", helperCards }),
      decision: `${buildDecisionInstructions()}\n\n${DECISION_PROMPT_TEMPLATE}`,
      drafterInstructions: buildDraftBaseInstructions(), drafterPromptTemplate: DRAFT_PROMPT_TEMPLATE,
      assistant: ASSISTANT_EXTRACTION_PROMPT, factsGuard: FACTS_GUARD, draftRules: DRAFT_RULES,
    },
  };
}
