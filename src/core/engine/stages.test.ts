import { describe, expect, it } from "vitest";
import { parseStage1, STAGE1_ELEMENTS, UNSET } from "./stage1";
import { buildIndex, mergeFile, pickItem, pickItems, requestedInfo, type MergeInfoEntry } from "./stage23";
import { ALLOWED_DECISIONS, parseStage4, STAGE4_PROMPT, stage4Instructions } from "./stage4";
import { buildActionResult, detectActionKind, executePassThrough, verifyAndPlanStage5 } from "./stage5";
import { parseStage6, STAGE6_PROMPT, stage6Input, stage6Instructions } from "./stage6";
import { buildConversationState, STAGE7_STATE_KEYS } from "./stage7";

const entries: MergeInfoEntry[] = [
  {
    section_name: "الشحن والتوصيل", section_id: "SEC-SHIP",
    subsection_name: "مدد التوصيل", subsection_id: "SUB-TIME",
    info_name: "مدة الشحن للقاهرة", info_id: "INFO-SHIP-CAIRO",
    info_value: "الشحن خلال 3 أيام عمل",
    use_when: "عند السؤال عن مدة التوصيل للقاهرة",
    do_not_use_when: "في طلبات الشحن الدولي",
    usage_conditions: "بعد تأكيد المحافظة",
    use_with_whom: "كل العملاء",
    do_not_use_with_whom: "عملاء خارج مصر",
    priority: "عالية", status: "active", source_method: "ثابتة", updated_at: "2026-11-26T00:00:00Z",
  },
  {
    section_name: "الشحن والتوصيل", section_id: "SEC-SHIP",
    subsection_name: "مدد التوصيل", subsection_id: "SUB-TIME",
    info_name: "عرض قديم", info_id: "INFO-OLD",
    info_value: "عرض منتهي",
    use_when: "", do_not_use_when: "", usage_conditions: "", use_with_whom: "", do_not_use_with_whom: "",
    priority: "منخفضة", status: "inactive", source_method: "ثابتة", updated_at: "2026-11-20T00:00:00Z",
  },
];

describe("reply engine stages 1–3", () => {
  it("every one of the 16 elements is present, missing ones are «غير محدد»", () => {
    const r = parseStage1({ intent: "سؤال عن الشحن" }, buildIndex(entries));
    expect(Object.keys(r.elements)).toHaveLength(16);
    expect(r.elements.intent).toBe("سؤال عن الشحن");
    expect(r.elements.mood).toBe(UNSET);
    expect(STAGE1_ELEMENTS).toHaveLength(16);
  });
  it("keeps only requested ids that exist in the index", () => {
    const r = parseStage1({ requested_info_ids: ["INFO-SHIP-CAIRO", "INFO-OLD", "FAKE"] }, buildIndex(entries));
    expect(r.requestedIds).toEqual(["INFO-SHIP-CAIRO"]);
  });
  it("index lists only active merge entries without values", () => {
    const idx = buildIndex(entries);
    expect(idx).toEqual([{ name: "مدة الشحن للقاهرة", id: "INFO-SHIP-CAIRO", branch1: "الشحن والتوصيل", branch2: "مدد التوصيل" }]);
  });
  it("Stage 1 receives a semantic section > subsection > customer-situation path without values", async () => {
    const { stage1Input } = await import("./stage1");
    const input = JSON.parse(stage1Input({ lastMessage: "طلبي اتأخر", recent: [], lastState: null, index: buildIndex(entries) }));
    expect(input.فهرس_المعلومات).toEqual([{
      المسار_الدلالي: "الشحن والتوصيل > مدد التوصيل > مدة الشحن للقاهرة",
      اسم_المعلومة: "مدة الشحن للقاهرة",
      المعرف_الأساسي: "INFO-SHIP-CAIRO",
      التفريع_الأول: "الشحن والتوصيل",
      التفريع_الثاني: "مدد التوصيل",
    }]);
    expect(JSON.stringify(input.فهرس_المعلومات)).not.toContain("الشحن خلال 3 أيام عمل");
  });
  it("picks matched items by name, else the only active item", () => {
    const items = [{ id: "a", name: "تيشيرت" }, { id: "b", name: "بنطلون" }];
    expect(pickItem(items, "التيشيرت الأبيض", null)?.id).toBe("a");
    expect(pickItems(items, "تيشيرت وبنطلون", null).map((x) => x.id)).toEqual(["a", "b"]);
    expect(pickItem(items, UNSET, null)).toBeNull();
    expect(pickItem([items[0]!], UNSET, null)?.id).toBe("a");
  });
  it("merged file preserves section → subsection → info → value with usage rules and settings", () => {
    const stage1 = parseStage1({ requested_info_ids: ["INFO-SHIP-CAIRO"] }, buildIndex(entries));
    const f = mergeFile({ stage1, products: [], info: requestedInfo(entries, stage1.requestedIds), customerRecords: {} }, {});
    const item = f.الجزء_الثاني_بيانات_صفحة_الدمج[0]?.الأقسام_الداخلية[0]?.المعلومات[0];
    expect(f.الجزء_الثاني_بيانات_صفحة_الدمج[0]?.القسم).toBe("الشحن والتوصيل");
    expect(f.الجزء_الثاني_بيانات_صفحة_الدمج[0]?.معرف_القسم).toBe("SEC-SHIP");
    expect(item?.اسم_المعلومة).toBe("مدة الشحن للقاهرة");
    expect(item?.قيمة_المعلومة).toBe("الشحن خلال 3 أيام عمل");
    expect(item?.ضوابط_الاستخدام.متى_تستخدم).toBe("عند السؤال عن مدة التوصيل للقاهرة");
    expect(item?.إعدادات_المعلومة.طريقة_الحصول).toBe("ثابتة");
  });
});

describe("reply engine stages 4–5", () => {
  const stage1 = parseStage1({ intent: "استفسار عن الشحن", requested_info_ids: ["INFO-SHIP-CAIRO"] }, buildIndex(entries));
  const unified = mergeFile({ stage1, products: [], info: requestedInfo(entries, stage1.requestedIds), customerRecords: {} }, {});

  it("Stage 4 keeps the 16 allowed decisions and rejects any unlisted decision", () => {
    expect(ALLOWED_DECISIONS).toHaveLength(16);
    expect(stage4Instructions().startsWith(STAGE4_PROMPT)).toBe(true);
    const r = parseStage4({
      situation_summary: "العميل يسأل عن مدة الشحن",
      decisions: ["الرد بالمعلومات.", "قرار مخترع", "Cross-sell (بيع مكمل)"],
      execution_requirements: { requires_action: false, action: "لا يوجد" },
    });
    expect(r.decisions).toEqual(["الرد بالمعلومات", "Cross-sell (بيع مكمل)"]);
    expect(r.rejected_decisions).toEqual(["قرار مخترع"]);
  });

  it("Stage 4 requires the named conversation/database discrepancy output and customer correction alert", () => {
    const name = "وجه الخلاف بين البيانات المستخرجة من المحادثه والبيانات المستخرجه من قاعدة البيانات";
    expect(STAGE4_PROMPT).toContain(name);
    expect(STAGE4_PROMPT).toContain("إذا كان هذا المخرج له قيمة، فلابد من تنبيه العميل بأن هناك معلومة تحتاج تصحيح");
    const custom = stage4Instructions("تعليمات المالك المحفوظة");
    expect(custom.startsWith("تعليمات المالك المحفوظة")).toBe(true);
    expect(custom).toContain('"data_discrepancy"');
    expect(custom).toContain("إن كان له قيمة فلابد من تنبيه العميل بأن هناك معلومة تحتاج تصحيح");
  });

  it("Stage 4 preserves a discrepancy value and uses «لا يوجد» when there is none", () => {
    const value = "العميل ذكر أن الشحن 50 جنيهًا بينما قاعدة البيانات تسجل 75 جنيهًا";
    expect(parseStage4({ data_discrepancy: value }).data_discrepancy).toBe(value);
    expect(parseStage4({}).data_discrepancy).toBe("لا يوجد");
    expect(parseStage4({ data_discrepancy: "" }).data_discrepancy).toBe("لا يوجد");
  });

  it("Stage 5 passes the discrepancy to Stage 6 on both action and pass-through paths", () => {
    const value = "العميل ذكر أن الشحن 50 جنيهًا بينما قاعدة البيانات تسجل 75 جنيهًا";
    const withDiscrepancy = parseStage4({ decisions: ["الرد بالمعلومات"], data_discrepancy: value });
    const passed = executePassThrough(withDiscrepancy, unified);
    const action = buildActionResult({
      stage4: withDiscrepancy, status: "نجح", executedAction: "لا يوجد", resultText: "تم التحقق",
      resultingData: {}, confirmed: true, confirmationNote: "تم التحقق", nextStep: "تسليم", ranAction: true,
    });
    for (const result of [passed, action]) {
      expect(result.resulting_data["وجه_الخلاف_بين_بيانات_المحادثة_وقاعدة_البيانات"]).toBe(value);
      const input = JSON.parse(stage6Input({ lastMessage: "الشحن بكام؟", recent: [], stage5: result, style: {} }));
      expect(input.مخرجات_المرحلة_الخامسة.البيانات_الناتجة.وجه_الخلاف_بين_بيانات_المحادثة_وقاعدة_البيانات).toBe(value);
      expect(input.تنبيه_إلزامي_للعميل).toBe(`لابد من تنبيه العميل بأن هناك معلومة تحتاج تصحيح. وجه الخلاف: ${value}`);
    }
  });

  it("Stage 6 does not request a correction when the discrepancy is «لا يوجد»", () => {
    const withoutDiscrepancy = parseStage4({ decisions: ["الرد بالمعلومات"] });
    const result = executePassThrough(withoutDiscrepancy, unified);
    const input = JSON.parse(stage6Input({ lastMessage: "الشحن بكام؟", recent: [], stage5: result, style: {} }));
    expect(input.تنبيه_إلزامي_للعميل).toBe("لا يوجد");
  });

  it("Stage 5 Path 2 (no action): verify → outputs → confirm → pass", () => {
    const s4 = parseStage4({
      situation_summary: "العميل يسأل عن الشحن",
      decisions: ["الرد بالمعلومات"],
      execution_requirements: { requires_action: false, action: "لا يوجد" },
    });
    const s5 = executePassThrough(s4, unified);
    expect(s5.path).toBe("pass_through");
    expect(s5.steps_trace).toEqual(["تحقق", "مخرجات", "تأكيد", "تمرير"]);
    expect(s5.execution_status).toBe("نجح");
    expect(s5.executed_action).toBe("لا يوجد");
    expect(s5.confirmed).toBe(true);
    expect(s5.failure_reason).toBe("لا يوجد");
    expect(s5.next_step).toBe("تمرير");
  });

  it("Stage 5 Path 2 flags missing data when info and customer records are truly empty", () => {
    const emptyUnified = mergeFile({ stage1, products: [], info: [], customerRecords: { العميل: null, الطلبات: [] } }, {});
    const s4 = parseStage4({ situation_summary: "سؤال بدون بيانات", decisions: ["الرد بالمعلومات"], execution_requirements: { requires_action: false } });
    const s5 = executePassThrough(s4, emptyUnified);
    expect(s5.confirmed).toBe(false);
    expect(s5.execution_status).toBe("جزئي");
    expect(s5.next_step).toBe("تصعيد");
  });

  it("Stage 5 Path 1 stops at verification when required action has missing data", () => {
    const s4 = parseStage4({
      situation_summary: "العميل يريد إنشاء طلب بدون عنوان",
      decisions: ["بدء إجراء", "طلب معلومات ناقصة"],
      execution_requirements: { requires_action: true, action: "إنشاء طلب جديد", missing_data: ["العنوان", "المحافظة"] },
    });
    const plan = verifyAndPlanStage5(s4);
    expect(plan.path).toBe("action");
    expect(plan.actionKind).toBe("create_order");
    expect(plan.blockedReason).toContain("العنوان");
    expect(plan.nextStepOnBlock).toBe("استكمال");
  });

  it("Stage 5 Path 1 (action succeeded): verify → action → outputs → confirm → deliver", () => {
    const s4 = parseStage4({
      situation_summary: "تأكيد إلغاء الطلب",
      decisions: ["بدء إجراء"],
      execution_requirements: { requires_action: true, action: "إلغاء الطلب" },
    });
    expect(detectActionKind(s4)).toBe("cancel_order");
    const s5 = buildActionResult({
      stage4: s4, status: "نجح", executedAction: "إلغاء الطلب", resultText: "تم الإلغاء",
      resultingData: { order_id: "o1" }, confirmed: true, confirmationNote: "تم التحقق", nextStep: "تسليم", ranAction: true,
    });
    expect(s5.steps_trace).toEqual(["تحقق", "إجراء", "مخرجات", "تأكيد", "تسليم"]);
    expect(s5.next_step).toBe("تسليم");
  });
});

describe("reply engine stages 6–7", () => {
  const stage1 = parseStage1({ intent: "شراء منتج", product: "شنطة جلد", mood: "حماسي", order_type: "قطاعي" }, buildIndex(entries));
  const s4 = parseStage4({ situation_summary: "طلب شراء", decisions: ["بدء إجراء"], execution_requirements: { requires_action: true, action: "إنشاء طلب جديد" } });
  const s5 = buildActionResult({
    stage4: s4, status: "نجح", executedAction: "إنشاء طلب جديد", resultText: "تم تسجيل الطلب #ORD-123",
    resultingData: { order: { reference: "ORD-123" } }, confirmed: true, confirmationNote: "تم التحقق", nextStep: "تسليم", ranAction: true,
  });

  it("Stage 6 uses the verbatim prompt, includes style card and cleans reply text", () => {
    expect(stage6Instructions()).toBe(STAGE6_PROMPT);
    const inp = JSON.parse(stage6Input({ lastMessage: "أكّد الطلب", recent: [], stage5: s5, style: { tone: "friendly", dialect: "ar", instructions: "مصري ودود" } }));
    expect(inp.مخرجات_المرحلة_الخامسة.القرار_المنفذ).toBe("بدء إجراء");
    expect(inp.محتوى_بطاقة_النبرة_والأسلوب.تعليمات_الأسلوب).toBe("مصري ودود");
    expect(parseStage6("```\nتم تسجيل طلبك بنجاح\n```")).toBe("تم تسجيل طلبك بنجاح");
  });

  it("Stage 7 produces all 17 required conversation state fields and preserves prior values", () => {
    expect(STAGE7_STATE_KEYS).toHaveLength(17);
    const state = buildConversationState({
      stage1, stage5: s5, finalReply: "تم تسجيل طلبك برقم ORD-123 بنجاح.",
      prevState: { "نوع العميل": "عميل متكرر" },
    });
    expect(Object.keys(state)).toHaveLength(17);
    expect(state["آخر نية للعميل"]).toBe("شراء منتج");
    expect(state["آخر منتج / خدمة كان يتحدث عنها العميل"]).toBe("شنطة جلد");
    expect(state["آخر طلب طلبه العميل"]).toBe("ORD-123");
    expect(state["نوع العميل"]).toBe("عميل متكرر");
    expect(state["آخر إجراء قمنا به للعميل وانتهى"]).toBe("إنشاء طلب جديد");
    expect(state["إجراء قائم حاليًا للعميل"]).toBe("لا يوجد");
    expect(state["آخر رد تم الرد به على العميل"]).toBe("تم تسجيل طلبك برقم ORD-123 بنجاح.");
    expect(state["حالة المحادثة الحالية"]).toBe("تم تنفيذ الإجراء وتسليم النتيجة");
  });
});

import { REPLY_STAGES } from "./architecture";
describe("reply architecture page", () => {
  it("lists every backend element without merging", () => {
    expect(REPLY_STAGES.find((s) => s.n === 1)?.outputs).toHaveLength(16);
    expect(REPLY_STAGES.find((s) => s.n === 4)?.outputs).toHaveLength(9);
    expect(REPLY_STAGES.find((s) => s.n === 4)?.outputs).toContain("وجه الخلاف بين البيانات المستخرجة من المحادثه والبيانات المستخرجه من قاعدة البيانات (data_discrepancy)");
    expect(REPLY_STAGES.find((s) => s.n === 5)?.outputs).toHaveLength(11);
    expect(REPLY_STAGES.find((s) => s.n === 7)?.outputs).toHaveLength(17);
  });
});
