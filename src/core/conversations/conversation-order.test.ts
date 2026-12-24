import { describe, expect, it } from "vitest";
import {
  buildConversationOrderPrompt,
  buildCustomerOrderSummaryMessage,
  extractPhonesFromConversationMessages,
  findDuplicateOrderMatch,
  matchesConversationSearchQuery,
  normalizeArabicDigits,
  normalizePhoneDigits,
  normalizeSearchText,
  parseConversationOrderFlexible,
  phoneSearchCandidates,
  type DuplicateOrder,
} from "./conversation-order";

describe("conversation order pure helpers", () => {
  it("normalizes Arabic/Persian digits and Egyptian phone formats", () => {
    expect(normalizeArabicDigits("٠١٢٣ ۰۱۲۳")).toBe("0123 0123");
    expect(normalizePhoneDigits("+٢٠ ١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
    expect(normalizePhoneDigits("20-10-1234-5678")).toBe("01012345678");
    expect(phoneSearchCandidates("01012345678")).toEqual(
      expect.arrayContaining(["01012345678", "201012345678", "1012345678"]),
    );
    expect(normalizeSearchText("إِبراهيم ــ، وَة؟  أحمد")).toBe("ابراهيم وه احمد");
  });

  it("extracts connected and scattered phones from at most four inbound messages", () => {
    expect(
      extractPhonesFromConversationMessages([
        { direction: "inbound", body: "+20 1012345678" },
        { direction: "outbound", body: "تم" },
      ]),
    ).toEqual(["01012345678"]);
    expect(
      extractPhonesFromConversationMessages([
        { direction: "inbound", body: "الرقم 01" },
        { direction: "inbound", body: "012" },
        { direction: "inbound", body: "3456" },
        { direction: "inbound", body: "78" },
      ]),
    ).toEqual(["01012345678"]);
    expect(
      extractPhonesFromConversationMessages([
        { direction: "inbound", body: "01" },
        { direction: "outbound", body: "012345678" },
        { direction: "inbound", body: "345678" },
      ]),
    ).toEqual([]);
  });

  it("gives metadata precedence over repeated message text", () => {
    const input = {
      subject: "طلب حقيبة",
      customerName: "أحمد",
      customerEmail: "a@example.com",
      customerPhone: "01012345678",
      customerAlternatePhone: null,
      messageBodies: ["أحمد طلب حقيبة", "تغليف هدية"],
      conversationPhones: [],
    };
    expect(matchesConversationSearchQuery(input, "أحمد")).toEqual({
      matched: true,
      matchedByMessage: false,
    });
    expect(matchesConversationSearchQuery(input, "تغليف")).toEqual({
      matched: true,
      matchedByMessage: true,
    });
    expect(
      matchesConversationSearchQuery(
        {
          ...input,
          messageBodies: [],
          subject: null,
          customerName: null,
          customerEmail: null,
          customerPhone: null,
        },
        "!!!",
      ),
    ).toEqual({ matched: false, matchedByMessage: false });
    expect(matchesConversationSearchQuery(input, "")).toEqual({
      matched: true,
      matchedByMessage: false,
    });
  });

  it("matches conversation phone and scattered message phone", () => {
    const scattered = extractPhonesFromConversationMessages([
      { direction: "inbound", body: "01" },
      { direction: "inbound", body: "012" },
      { direction: "inbound", body: "345678" },
    ]);
    expect(
      matchesConversationSearchQuery(
        {
          subject: null,
          customerName: null,
          customerEmail: null,
          customerPhone: null,
          customerAlternatePhone: null,
          messageBodies: ["01", "012", "345678"],
          conversationPhones: scattered,
        },
        "01012345678",
      ),
    ).toEqual({ matched: true, matchedByMessage: true });
    expect(
      matchesConversationSearchQuery(
        {
          subject: null,
          customerName: null,
          customerEmail: null,
          customerPhone: null,
          customerAlternatePhone: null,
          messageBodies: ["01", "012", "345678"],
          conversationPhones: [],
        },
        "01012345678",
      ),
    ).toEqual({ matched: false, matchedByMessage: false });
    expect(
      matchesConversationSearchQuery(
        {
          subject: null,
          customerName: null,
          customerEmail: null,
          customerPhone: null,
          customerAlternatePhone: null,
          messageBodies: ["رقمي +20 1012345678"],
          conversationPhones: [],
        },
        "01012345678",
      ),
    ).toEqual({ matched: true, matchedByMessage: true });
  });

  it("prioritizes conversation, customer, then phone and ignores inactive orders", () => {
    const base: DuplicateOrder = {
      id: "x",
      reference: null,
      status: "pending",
      total: 1,
      currency: "EGP",
      created_at: "2025-01-01",
      is_active: true,
      customer_id: "c1",
      conversation_id: null,
      phone: "01012345678",
    };
    const orders: DuplicateOrder[] = [
      { ...base, id: "inactive", is_active: false, conversation_id: "conv" },
      { ...base, id: "conversation", conversation_id: "conv", created_at: "2024-01-01" },
      { ...base, id: "customer", conversation_id: null, created_at: "2026-01-01" },
      {
        ...base,
        id: "phone",
        customer_id: "other",
        phone: "01099999999",
        created_at: "2027-01-01",
      },
    ];
    expect(
      findDuplicateOrderMatch(orders, {
        conversationId: "conv",
        customerId: "c1",
        phones: ["01099999999"],
      }),
    ).toMatchObject({ id: "conversation", matchReason: "conversation" });
    expect(
      findDuplicateOrderMatch(orders, { conversationId: "other", customerId: "c1", phones: [] }),
    ).toMatchObject({ id: "customer", matchReason: "customer" });
    expect(
      findDuplicateOrderMatch(orders, {
        conversationId: "other",
        customerId: "c2",
        phones: ["01099999999"],
      }),
    ).toMatchObject({ id: "phone", matchReason: "phone" });
    expect(
      findDuplicateOrderMatch([{ ...base, customer_id: null }], {
        conversationId: "other",
        customerId: null,
        phones: [],
      }),
    ).toBeNull();
    expect(
      findDuplicateOrderMatch([{ ...base, customer_id: "other" }], {
        conversationId: "other",
        customerId: "c2",
        phones: ["123"],
      }),
    ).toBeNull();
  });

  it("parses partial data, Arabic numbers, and drops malformed values", () => {
    expect(
      parseConversationOrderFlexible({
        recipientName: " أحمد ",
        phone: "٠١٠١٢٣٤٥٦٧٨",
        shippingAmount: "٧٥ جنيه",
        total: "bad",
        items: [{ itemName: "حقيبة", quantity: "٢" }, null, { unitPrice: "١٢٥٫٥" }],
      }),
    ).toEqual({
      recipientName: "أحمد",
      phone: "01012345678",
      shippingAmount: 75,
      items: [{ itemName: "حقيبة", quantity: 2 }, { unitPrice: 125.5 }],
    });
    expect(parseConversationOrderFlexible(null)).toEqual({});
    expect(parseConversationOrderFlexible({ items: [{ quantity: "bad" }] })).toEqual({ items: [] });
  });

  it("builds a JSON-only prompt with active catalog and shipping", () => {
    const prompt = buildConversationOrderPrompt({
      transcript: "أريد حقيبة",
      products: [{ id: "p1", name: "حقيبة", variants: [{ id: "v1", name: "أحمر" }] }],
      regions: [{ id: "r1", name: "القاهرة" }],
      defaultShippingFee: 75,
    });
    expect(prompt).toContain("JSON فقط");
    expect(prompt).toContain("p1");
    expect(prompt).toContain("v1");
    expect(prompt).toContain("75");
    expect(prompt).toContain("سجل المحادثة");
    expect(prompt).toContain("لا تخترع أي معرّفات");
  });
});

describe("customer order summary message", () => {
  it("includes customer, order, items, total, and address while omitting empty values", () => {
    const message = buildCustomerOrderSummaryMessage({
      reference: "ORD-123",
      recipientName: "منى",
      phone: null,
      shippingCity: "القاهرة",
      shippingAddress: "شارع 10",
      lines: [{ itemName: "شنطة", quantity: 2, unitPrice: 220, totalPrice: 440 }],
      subtotal: 440,
      shippingAmount: 50,
      discountAmount: 0,
      total: 490,
      currency: "EGP",
      notes: null,
    });
    expect(message).toContain("أهلاً منى");
    expect(message).toContain("رقم الطلب: ORD-123");
    expect(message).toContain("- شنطة × 2 — 440 EGP");
    expect(message).toContain("الإجمالي: 490 EGP");
    expect(message).toContain("العنوان: شارع 10");
    expect(message).not.toContain("الخصم:");
    expect(message).not.toContain("null");
    expect(message).not.toContain("undefined");
  });

  it("works when recipient name, lines, or total are missing", () => {
    const message = buildCustomerOrderSummaryMessage({
      reference: "ORD-456",
      recipientName: null,
      phone: null,
      shippingCity: null,
      shippingAddress: null,
      lines: [],
      subtotal: null,
      shippingAmount: null,
      discountAmount: 0,
      total: null,
      currency: "EGP",
      notes: null,
    });
    expect(message).toContain("تم تسجيل طلبك بنجاح");
    expect(message).toContain("رقم الطلب: ORD-456");
    expect(message).not.toContain("المنتجات:");
    expect(message).not.toContain("الإجمالي:");
    expect(message).not.toContain("null");
    expect(message).not.toContain("undefined");
  });
});
