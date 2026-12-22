import { describe, expect, it } from "vitest";
import { analyzeAndExtractStageThree } from "./extraction-analysis";
import { planExecution } from "./execution-planner";
import type { ResolvedIntentOutput } from "./types";

const sampleReception: ResolvedIntentOutput = {
  status: "resolved",
  primaryIntent: "order_creation",
  routeId: "route_order_creation",
  intendedProduct: { resolution: "resolved", rawMention: "سيروم", normalizedHint: "سيروم" },
  customerGoal: "طلب منتج",
  confidence: 0.95,
  evidence: { matchedSignals: ["احجزلي"], sentiment: "positive" },
};

describe("المرحلة 3: الاستخراج والتحليل السياقي الموجه", () => {
  it("يستخرج الكيانات ويربط التوجيهات المعرفية من البطاقات دون تشغيل برمجيات", () => {
    const plan = planExecution(sampleReception, { text: "احجزلي قطعتين واسمي محمد 01012345678 في المعادي" });
    const analysis = analyzeAndExtractStageThree({
      plan,
      customerText: "احجزلي قطعتين واسمي محمد 01012345678 في المعادي",
      assembledCards: {
        primaryCard: {
          cardId: "card_order_creation",
          nameAr: "إنشاء الطلب",
          category: "intent",
          role: "primary",
          description: "وصف",
          prohibitions: [],
          status: "active",
          instructions: "تأكد من العنوان ورقم الهاتف",
          examples: [],
        },
      },
    });

    expect(analysis.entities.contact.phoneNumber).toBe("01012345678");
    expect(analysis.entities.contact.recipientName).toContain("محمد");
    expect(analysis.entities.shipping.rawAddressText).toContain("المعادي");
    expect(analysis.entities.order.quantity).toBe(2);
    expect(analysis.contextualInsights.length).toBe(1);
    expect(analysis.contextualInsights[0]?.sourceCardId).toBe("card_order_creation");
  });
});
