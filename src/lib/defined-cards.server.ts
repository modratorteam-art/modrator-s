import { DEFINED_CARD_IDS, type CardId, type StoreCardContent } from "@/core/defined-cards/types";
import { getDefaultCardInstructions } from "@/core/defined-cards/defaults";
import { getCardDefinition, isValidCardId } from "@/core/defined-cards/registry";

type StoreCardRow = {
  workspace_id: string;
  card_id: string;
  instructions: string;
  examples: unknown;
  is_active: boolean;
  updated_at: string | null;
};

function toContent(row: StoreCardRow): StoreCardContent {
  const cardId = row.card_id as CardId;
  const examples = Array.isArray(row.examples)
    ? row.examples.filter((value): value is string => typeof value === "string")
    : [];
  return {
    cardId,
    workspaceId: row.workspace_id,
    title: getCardDefinition(cardId).nameAr,
    instructions: row.instructions,
    examples,
    isActive: row.is_active,
    updatedAt: row.updated_at ?? "",
  };
}

async function readWorkspaceCards(db: any, workspaceId: string): Promise<StoreCardRow[]> {
  const result = await db
    .from("store_defined_cards")
    .select("workspace_id,card_id,instructions,examples,is_active,updated_at")
    .eq("workspace_id", workspaceId);
  if (result.error) throw new Error(`تعذر تحميل بطاقات المتجر: ${result.error.message}`);
  return (result.data ?? []) as StoreCardRow[];
}

/** Loads the twelve store cards and inserts defaults only for cards that do not yet exist. */
export async function getOrSeedStoreCards(
  db: any,
  workspaceId: string,
): Promise<StoreCardContent[]> {
  if (!workspaceId.trim()) throw new Error("workspaceId مطلوب لتحميل البطاقات");

  const existing = await readWorkspaceCards(db, workspaceId);
  const existingIds = new Set(
    existing.map((row) => row.card_id).filter((cardId): cardId is CardId => isValidCardId(cardId)),
  );
  const missing = DEFINED_CARD_IDS.filter((cardId) => !existingIds.has(cardId));

  if (missing.length > 0) {
    const defaults = missing.map((cardId) => {
      const content = getDefaultCardInstructions(cardId);
      return {
        workspace_id: workspaceId,
        card_id: cardId,
        instructions: content.instructions,
        examples: content.examples,
        is_active: true,
      };
    });
    const seeded = await db
      .from("store_defined_cards")
      .upsert(defaults, { onConflict: "workspace_id,card_id", ignoreDuplicates: true });
    if (seeded.error)
      throw new Error(`تعذر إعداد بطاقات المتجر الافتراضية: ${seeded.error.message}`);
  }

  const rows = await readWorkspaceCards(db, workspaceId);
  const byId = new Map<CardId, StoreCardRow>();
  for (const row of rows) {
    if (isValidCardId(row.card_id)) byId.set(row.card_id, row);
  }
  const result = DEFINED_CARD_IDS.map((cardId) => {
    const row = byId.get(cardId);
    if (!row) throw new Error(`بطاقة المتجر ${cardId} لم تُحفظ بعد إعداد القيم الافتراضية`);
    return toContent(row);
  });
  return result;
}

/** Updates only the requested workspace/card row; callers using an authenticated client remain RLS-scoped. */
export async function updateStoreCard(
  db: any,
  workspaceId: string,
  cardId: CardId,
  patch: { instructions?: string; examples?: string[]; isActive?: boolean },
): Promise<StoreCardContent> {
  if (!workspaceId.trim()) throw new Error("workspaceId مطلوب لتعديل البطاقة");
  if (!isValidCardId(cardId)) throw new Error("معرّف البطاقة غير صالح");
  if (Object.keys(patch).length === 0) throw new Error("لا توجد تغييرات لحفظها");

  const values: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.instructions !== undefined) values["instructions"] = patch.instructions;
  if (patch.examples !== undefined) values["examples"] = patch.examples;
  if (patch.isActive !== undefined) values["is_active"] = patch.isActive;

  const result = await db
    .from("store_defined_cards")
    .update(values)
    .eq("workspace_id", workspaceId)
    .eq("card_id", cardId)
    .select("workspace_id,card_id,instructions,examples,is_active,updated_at")
    .maybeSingle();
  if (result.error) throw new Error(`تعذر تعديل بطاقة المتجر: ${result.error.message}`);
  if (!result.data) throw new Error("البطاقة غير موجودة في مساحة العمل");
  return toContent(result.data as StoreCardRow);
}
