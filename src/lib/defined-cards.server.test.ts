import { describe, expect, it } from "vitest";
import { getDefaultCardInstructions } from "@/core/defined-cards/defaults";
import { DEFINED_CARD_IDS } from "@/core/defined-cards/types";
import { getOrSeedStoreCards, updateStoreCard } from "./defined-cards.server";

type Row = Record<string, unknown>;

function fakeDb(initial: Row[] = []) {
  const rows = [...initial];
  const from = (table: string) => {
    if (table !== "store_defined_cards") throw new Error(`unexpected table ${table}`);
    const filters: Array<(row: Row) => boolean> = [];
    let operation: "select" | "upsert" | "update" = "select";
    let payload: Row | Row[] = {};
    const execute = () => {
      if (operation === "upsert") {
        for (const candidate of payload as Row[]) {
          const duplicate = rows.some(
            (row) =>
              row["workspace_id"] === candidate["workspace_id"] &&
              row["card_id"] === candidate["card_id"],
          );
          if (!duplicate)
            rows.push({
              id: `id-${rows.length + 1}`,
              updated_at: "2026-01-01T00:00:00Z",
              ...candidate,
            });
        }
        return { data: null, error: null };
      }
      const matching = rows.filter((row) => filters.every((filter) => filter(row)));
      if (operation === "update") {
        for (const row of matching) Object.assign(row, payload);
      }
      return { data: matching, error: null };
    };
    const query: any = {
      select: () => query,
      eq: (key: string, value: unknown) => {
        filters.push((row: Row) => row[key] === value);
        return query;
      },
      upsert: (value: Row[]) => {
        operation = "upsert";
        payload = value;
        return query;
      },
      update: (value: Row) => {
        operation = "update";
        payload = value;
        return query;
      },
      maybeSingle: async () => {
        const result = execute();
        return {
          ...result,
          data: Array.isArray(result.data) ? (result.data[0] ?? null) : result.data,
        };
      },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(execute()).then(resolve),
    };
    return query;
  };
  return { db: { from }, rows };
}

const customReception = {
  workspace_id: "w1",
  card_id: "card_customer_reception",
  instructions: "تعليمات كتبها صاحب المتجر",
  examples: ["مثال مخصص"],
  is_active: true,
  updated_at: "2026-12-01T00:00:00Z",
};

describe("defined-card store persistence", () => {
  it("seeds all ten defaults and does not overwrite a store customization", async () => {
    const { db, rows } = fakeDb([customReception]);
    const result = await getOrSeedStoreCards(db, "w1");
    expect(result).toHaveLength(10);
    expect(result.map((card) => card.cardId)).toEqual([...DEFINED_CARD_IDS]);
    expect(rows).toHaveLength(10);
    expect(result.find((card) => card.cardId === "card_customer_reception")?.instructions).toBe(
      "تعليمات كتبها صاحب المتجر",
    );
    expect(result.find((card) => card.cardId === "card_order_creation")?.instructions).toBe(
      getDefaultCardInstructions("card_order_creation").instructions,
    );
  });

  it("seeds a second workspace independently", async () => {
    const { db, rows } = fakeDb([customReception]);
    const result = await getOrSeedStoreCards(db, "w2");
    expect(result).toHaveLength(10);
    expect(rows).toHaveLength(11);
    expect(result.every((card) => card.workspaceId === "w2")).toBe(true);
  });

  it("updates only the selected workspace and card", async () => {
    const { db, rows } = fakeDb([customReception, { ...customReception, workspace_id: "w2" }]);
    const updated = await updateStoreCard(db, "w1", "card_customer_reception", {
      instructions: "تعليمات جديدة",
    });
    expect(updated.instructions).toBe("تعليمات جديدة");
    expect(rows[0]?.["instructions"]).toBe("تعليمات جديدة");
    expect(rows[1]?.["instructions"]).toBe("تعليمات كتبها صاحب المتجر");
  });
});
