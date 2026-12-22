import { describe, expect, it, vi } from "vitest";
import { DeterministicMockClassifierModel } from "./intent-classifier";
import { runDefinedCardsPipeline } from "@/lib/defined-cards-pipeline.server";
import type { IOrderExecutionService } from "./interfaces";

type Row = Record<string, any>;

function fakeDb(initial: Record<string, Row[]> = {}) {
  const tables = Object.fromEntries(
    Object.entries(initial).map(([name, rows]) => [name, [...rows]]),
  ) as Record<string, Row[]>;
  const from = (table: string) => {
    const rows = tables[table] ?? (tables[table] = []);
    const filters: Array<(row: Row) => boolean> = [];
    let operation: "select" | "upsert" = "select";
    let payload: Row[] = [];
    let sort: { key: string; ascending: boolean } | null = null;
    let maxRows: number | null = null;
    const execute = () => {
      if (operation === "upsert") {
        for (const item of payload) {
          const duplicate = rows.some(
            (row) =>
              row["workspace_id"] === item["workspace_id"] && row["card_id"] === item["card_id"],
          );
          if (!duplicate)
            rows.push({
              id: `seed-${rows.length + 1}`,
              updated_at: "2026-12-01T00:00:00Z",
              ...item,
            });
        }
        return { data: null, error: null };
      }
      const selected = rows.filter((row) => filters.every((filter) => filter(row)));
      if (sort)
        selected.sort(
          (a, b) =>
            String(a[sort!.key]).localeCompare(String(b[sort!.key])) * (sort!.ascending ? 1 : -1),
        );
      return { data: maxRows === null ? selected : selected.slice(0, maxRows), error: null };
    };
    const query: any = {
      select: () => query,
      eq: (key: string, value: unknown) => {
        filters.push((row: Row) => row[key] === value);
        return query;
      },
      order: (key: string, options: { ascending: boolean } = { ascending: true }) => {
        sort = { key, ascending: options.ascending };
        return query;
      },
      limit: (value: number) => {
        maxRows = value;
        return query;
      },
      upsert: (value: Row[]) => {
        operation = "upsert";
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
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(execute()).then(resolve, reject),
    };
    return query;
  };
  return { from, tables } as any;
}

function fixtureDb() {
  return fakeDb({
    workspaces: [{ id: "w1", system: "ecommerce" }],
    catalog_items: [
      {
        id: "product-1",
        workspace_id: "w1",
        system: "ecommerce",
        name: "سيروم",
        price: 220,
        status: "active",
        description: "سيروم عناية بالبشرة",
        image_url: null,
        image_urls: [],
        item_variants: [],
      },
    ],
    shipping_regions: [
      { id: "region-tanta", workspace_id: "w1", system: "ecommerce", name: "طنطا", price: 35 },
    ],
    store_policies: [],
    store_defined_cards: [],
  });
}

const orderService: IOrderExecutionService = {
  saveDraft: vi.fn(async ({ conversationId }) => ({ draftId: conversationId })),
  createOrder: vi.fn(async () => ({ orderId: "order-test", reference: "TEST", total: 475 })),
  trackOrder: vi.fn(async () => null),
};

function run(
  messageText: string,
  draftText: string,
  recentMessages: Array<{ direction: "inbound" | "outbound"; body: string }> = [],
) {
  vi.mocked(orderService.createOrder).mockClear();
  return runDefinedCardsPipeline(
    fixtureDb(),
    {
      workspaceId: "w1",
      conversationId: "c1",
      messageId: "m1",
      versionId: "v1",
      messageText,
      recentMessages,
      mode: "live",
    },
    {
      classifier: new DeterministicMockClassifierModel(),
      drafter: { draft: async () => ({ text: draftText }) },
      orders: orderService,
    },
  );
}

describe("Defined Cards live pipeline safety", () => {
  it("answers a product and shipping-price inquiry only with catalog and region facts", async () => {
    const result = await run(
      "السيروم ده بكام وبتشحنوا لطنطا؟",
      "سعر السيروم 220 جنيه، والشحن لطنطا 35 جنيه.",
    );
    expect(result.intent).toBe("purchase_intent");
    expect(result.decision).toBe("answer_inquiry");
    expect(result.factPack.prices).toContain(220);
    expect(result.factPack.prices).toContain(35);
    expect(result.reply).toContain("220 جنيه");
    expect(result.reply).toContain("35 جنيه");
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("collects missing customer details for an incomplete purchase without saving an order", async () => {
    const result = await run(
      "عايز اشتري اتنين ورقمي 01012345678",
      "ممكن تبعت اسمك والعنوان بالتفصيل والمحافظة عشان نكمل البيانات؟",
    );
    expect(result.decision).toBe("collect_order_data");
    expect(result.reply).toContain("اسمك");
    expect(result.reply).toContain("العنوان");
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("never saves a complete-looking order before an explicit post-summary confirmation", async () => {
    const result = await run(
      "احجزلي سيروم عدد 2، اسمي أحمد محمد، رقم الموبايل 01012345678، المحافظة طنطا، عنواني شارع البحر رقم 10",
      "ملخص الطلب جاهز للمراجعة.",
    );
    expect(["collect_order_data", "summarize_order_for_confirmation"]).toContain(result.decision);
    expect(result.orderCommitted).toBe(false);
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("commits only after an explicit yes to the exact prior order summary", async () => {
    const result = await run("أيوه", "تم تسجيل طلبك رقم TEST والإجمالي 475 جنيه.", [
      {
        direction: "inbound",
        body: "احجزلي سيروم عدد 2، اسمي أحمد محمد، رقم الموبايل 01012345678، المحافظة طنطا، عنواني شارع البحر رقم 10",
      },
      {
        direction: "outbound",
        body: "ملخص الطلب: سيروم، العدد 2، سعر القطعة 220 جنيه، الشحن 35 جنيه، الإجمالي 475 جنيه. اسم المستلم أحمد محمد، رقم الموبايل 01012345678، المحافظة طنطا، العنوان شارع البحر رقم 10. لو البيانات دي صحيحة أكد الطلب بوضوح.",
      },
    ]);
    expect(result.decision).toBe("commit_order_request");
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
    expect(result.orderCommitted).toBe(true);
  });

  it("routes a complaint to a human immediately without drafting a delivery promise", async () => {
    const result = await run("المنتج جالي مكسور وعايز اشتكيكم", "سيتم حل المشكلة خلال يومين.");
    expect(result.decision).toBe("escalate_to_human");
    expect(result.outcome).toBe("human");
    expect(result.reply).not.toContain("خلال يومين");
    expect(result.reply).toContain("فريق خدمة العملاء");
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("replaces an invented 999 EGP price before returning the reply", async () => {
    const result = await run("السيروم ده بكام؟", "سعر السيروم 999 ج.م.");
    expect(result.issues.some((issue) => issue.kind === "price")).toBe(true);
    expect(result.reply).not.toContain("999");
    expect(result.reply).toContain("أؤكد لك السعر الدقيق");
    expect(result.factPack.prices).toContain(220);
  });
});
