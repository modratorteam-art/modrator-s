import { beforeEach, describe, expect, it, vi } from "vitest";

const stream = vi.fn();
vi.mock("ai", () => ({ streamText: (...args: unknown[]) => stream(...args) }));
vi.mock("@/core/ai/lovable.server", () => ({ resolveAi: async () => ({ provider: "openai", model: "test", client: { responses: () => ({}) } }) }));
vi.mock("./billing.server", () => ({ billedAiCall: async (_scope: unknown, _options: unknown, call: () => Promise<unknown>) => call() }));

import { runArchitecture } from "./runtime.server";

type Row = Record<string, any>;
function fakeDb() {
  const tables: Record<string, Row[]> = {
    workspaces: [{ id: "w1", system: "ecommerce" }],
    architecture_versions: [{ id: "v1", workspace_id: "w1", status: "active", version_number: 1 }],
    architecture_nodes: ["A02", "F03", "K17"].map((node_code) => ({ architecture_version_id: "v1", node_code, ai_instructions: null })),
    catalog_items: [{ id: "b1", workspace_id: "w1", status: "active", name: "شنطة باسوورد", price: null, item_variants: [
      { name: "قطاعي", price: 150, stock: 3, status: "active" }, { name: "جملة", price: 120, stock: 10, status: "active" },
    ] }],
  };
  const from = (name: string) => {
    const filters: ((r: Row) => boolean)[] = [];
    const exec = () => ({ data: (tables[name] ?? []).filter((r) => filters.every((f) => f(r))), error: null });
    const q: any = {
      select: () => q,
      eq: (key: string, value: unknown) => { filters.push((r) => r[key] === value); return q; },
      in: (key: string, values: unknown[]) => { filters.push((r) => values.includes(r[key])); return q; },
      limit: () => q,
      order: () => q,
      single: async () => { const r = exec(); return { ...r, data: r.data[0] ?? null }; },
      maybeSingle: async () => { const r = exec(); return { ...r, data: r.data[0] ?? null }; },
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(exec()).then(resolve),
    };
    return q;
  };
  return { from } as any;
}

function aiReply(text: string) {
  return { text: Promise.resolve(text), usage: Promise.resolve({ inputTokens: 10, outputTokens: 10 }) };
}

beforeEach(() => {
  stream.mockReset();
  stream.mockImplementation(({ instructions, prompt }: { instructions: string; prompt: string }) => {
    if (instructions.includes('"intent":"product_inquiry|purchase')) {
      const complaint = prompt.includes("رسالة العميل الحالية: ازاي");
      return aiReply(JSON.stringify({ intent: complaint ? "complaint" : "product_inquiry", confidence: 0.9, product: "شنطة باسوورد" }));
    }
    if (instructions.includes("أنت تطابق كلام العميل مع منتج")) {
      return aiReply(JSON.stringify({ productId: "b1" }));
    }
    if (instructions.includes("أنت تحدد المتغير المطلوب")) {
      const variantId = prompt.includes("رسالة العميل الحالية: جملة") ? "جملة" : null;
      return aiReply(JSON.stringify({ variantId, confidence: variantId ? "high" : "none" }));
    }
    return aiReply("سعر الجملة 120 ج.م");
  });
});

describe("runtime conversation memory", () => {
  it("answers a short variant follow-up with only that variant's approved price", async () => {
    const first = await runArchitecture(fakeDb(), "w1", "بكام شنطة باسوورد؟", "live");
    expect(first.outcome).toBe("clarify");
    expect(first.reply).toContain("قطاعي");
    expect(first.reply).toContain("جملة");
    for (const code of ["C15", "C35", "C36", "C37", "C38", "C39"]) {
      expect(first.trace.some((s) => s.code === code)).toBe(true);
    }

    const second = await runArchitecture(fakeDb(), "w1", "جملة", "live", { recentMessages: [
      { direction: "inbound", body: "بكام شنطة باسوورد؟" }, { direction: "outbound", body: first.reply },
    ] });
    expect(second.outcome).toBe("reply");
    expect(second.reply).toContain("120");
    expect(second.reply).not.toContain("150");
    expect(second.trace.some((s) => s.code === "C09")).toBe(true);
    expect(stream.mock.calls.some(([arg]) => String(arg.prompt).includes("- النظام: ") && String(arg.prompt).includes(first.reply))).toBe(true);
  });

  it("continues the product flow instead of handing over an objection to the bot", async () => {
    const result = await runArchitecture(fakeDb(), "w1", "ازاي يا عم بتقوللى مش عارف المنتج وهو عندك", "live");
    expect(result.intent).toBe("product_inquiry");
    expect(result.outcome).not.toBe("human");
    expect(result.trace.some((s) => s.code === "K11")).toBe(false);
  });

  it("stops at C35 when the matched product has no active variants", async () => {
    const db = fakeDb();
    const from = db.from;
    db.from = (name: string) => {
      const q = from(name);
      if (name !== "catalog_items") return q;
      const then = q.then;
      q.then = (resolve: (value: unknown) => unknown) => then((result: any) => resolve({
        ...result,
        data: result.data.map((item: any) => ({ ...item, price: 90, item_variants: [] })),
      }));
      return q;
    };

    const result = await runArchitecture(db, "w1", "بكام شنطة باسوورد؟", "live");

    expect(result.trace.some((step) => step.code === "C35" && step.detail === "لا توجد متغيرات نشطة")).toBe(true);
    for (const code of ["C36", "C37", "C38", "C39"]) {
      expect(result.trace.some((step) => step.code === code)).toBe(false);
    }
    expect(result.trace.some((step) => step.code === "C03")).toBe(true);
  });

  it("loads product description in G07 and includes it in facts", async () => {
    const db = fakeDb();
    const origFrom = db.from;
    db.from = (name: string) => {
      const q = origFrom(name);
      if (name !== "catalog_items") return q;
      const then = q.then;
      q.then = (resolve: (value: unknown) => unknown) => then((result: any) => resolve({
        ...result,
        data: result.data.map((item: any) => ({
          ...item,
          description: "فرشاة تجفيف 1200 وات حرارية",
        })),
      }));
      return q;
    };

    const result = await runArchitecture(db, "w1", "كام وات في الهيربراش؟", "sandbox");

    expect(result.facts[0]?.description).toBe("فرشاة تجفيف 1200 وات حرارية");
  });
});

describe("runtime pictures", () => {
  it("attaches the product pictures for a general picture request without links in the text", async () => {
    const db = fakeDb();
    const orig = db.from;
    db.from = (name: string) => {
      const q = orig(name);
      if (name !== "catalog_items") return q;
      const then = q.then;
      q.then = (resolve: (v: unknown) => unknown) => then((r: any) => resolve({ ...r, data: r.data.map((i: any) => ({ ...i, image_urls: ["w1/catalog/a.jpg", "w1/catalog/b.jpg"] })) }));
      return q;
    };
    stream.mockImplementation(({ instructions }: { instructions: string }) => {
      if (instructions.includes('"intent"')) return aiReply('{"intent":"product_inquiry","confidence":0.9,"product":"شنطة باسوورد"}');
      if (instructions.includes("productId")) return aiReply('{"productId":"b1"}');
      if (instructions.includes("variantId")) return aiReply('{"variantId":null,"confidence":"none"}');
      return aiReply("اتفضل الصور ![x](https://x.com/a.jpg)");
    });
    const r = await runArchitecture(db, "w1", "ممكن تورينى صور الشنطة", "live");
    expect(r.attachments?.map((a) => a.path)).toEqual(["w1/catalog/a.jpg", "w1/catalog/b.jpg"]);
    expect(r.reply).not.toContain("http");
  });
});
