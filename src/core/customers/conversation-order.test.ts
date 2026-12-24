import { describe, expect, it } from "vitest";
import {
  buildConversationOrderPrompt,
  extractPhonesFromConversationMessages,
  findDuplicateOrderMatch,
  matchesCustomerConversationQuery,
  normalizeArabicDigits,
  normalizePhoneDigits,
  normalizeSearchText,
  parseConversationOrderFlexible,
  phoneSearchCandidates,
} from "./conversation-order";

describe("conversation order pure helpers", () => {
  it("normalizes Arabic and Persian digits and Egyptian phone variants", () => {
    expect(normalizeArabicDigits("٠١٢٣٤٥٦٧٨٩ ۰۱۲۳۴۵۶۷۸۹")).toBe("0123456789 0123456789");
    expect(normalizePhoneDigits("+٢٠ ١٠١٢٣٤٥٦٧٨")).toBe("01012345678");
    expect(normalizePhoneDigits("20-10-1234-5678")).toBe("01012345678");
    expect(normalizePhoneDigits("010 1234-5678")).toBe("01012345678");
    expect(phoneSearchCandidates("01012345678")).toEqual(
      expect.arrayContaining(["01012345678", "201012345678", "1012345678"]),
    );
  });

  it("normalizes Arabic search text and punctuation", () => {
    expect(normalizeSearchText("إِبراهيم ــ، وَة؟  أحمد")).toBe("ابراهيم وه احمد");
  });

  it("extracts connected Egyptian phone formats and deduplicates", () => {
    expect(
      extractPhonesFromConversationMessages([
        { direction: "inbound", body: "اتصل +20 1012345678 أو ٠١٠١٢٣٤٥٦٧٨" },
        { direction: "outbound", body: "تم" },
      ]),
    ).toEqual(["01012345678"]);
  });

  it("joins one complete number split across up to four inbound messages only", () => {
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
    expect(
      extractPhonesFromConversationMessages([
        { direction: "inbound", body: "01 و 10" },
        { direction: "inbound", body: "12345678" },
      ]),
    ).toEqual([]);
  });

  it("matches name, email, conversation keyword, normalized phone, and scattered phone", () => {
    const input = {
      name: "أحمد إبراهيم",
      email: "ahmed@example.com",
      phone: "+20 10 1234 5678",
      messageBodies: ["عايز المنتج الأحمر", "01", "012", "345678"],
      conversationPhones: ["01012345678"],
    };
    expect(matchesCustomerConversationQuery(input, "ابراهيم")).toBe(true);
    expect(matchesCustomerConversationQuery(input, "example.com")).toBe(true);
    expect(matchesCustomerConversationQuery(input, "الأحمر")).toBe(true);
    expect(matchesCustomerConversationQuery(input, "١٠١٢")).toBe(true);
    expect(matchesCustomerConversationQuery(input, "01012345678")).toBe(true);
    expect(matchesCustomerConversationQuery(input, "")).toBe(true);
    expect(matchesCustomerConversationQuery(input, "12")).toBe(true);
    expect(
      matchesCustomerConversationQuery(
        {
          name: "عميل",
          email: null,
          phone: "01012345678",
          messageBodies: [],
          conversationPhones: [],
        },
        "12",
      ),
    ).toBe(false);
    expect(
      matchesCustomerConversationQuery(
        {
          name: "عميل",
          email: null,
          phone: null,
          alternatePhone: null,
          messageBodies: [],
          conversationPhones: [],
        },
        "!!!",
      ),
    ).toBe(false);
  });

  it("prioritizes conversation then customer then newest phone match and ignores inactive orders", () => {
    const orders = [
      {
        id: "old-conversation",
        reference: "OLD",
        status: "pending",
        total: 100,
        currency: "EGP",
        created_at: "2025-01-01",
        is_active: true,
        customer_id: "u1",
        conversation_id: "c1",
        phone: "01012345678",
      },
      {
        id: "new-conversation",
        reference: "NEW",
        status: "pending",
        total: 200,
        currency: "EGP",
        created_at: "2025-02-01",
        is_active: true,
        customer_id: "u1",
        conversation_id: "c1",
        phone: "01012345678",
      },
      {
        id: "inactive",
        reference: "OFF",
        status: "pending",
        total: 500,
        currency: "EGP",
        created_at: "2026-01-01",
        is_active: false,
        customer_id: "u1",
        conversation_id: "c1",
        phone: "01012345678",
      },
      {
        id: "customer",
        reference: "CUS",
        status: "pending",
        total: 300,
        currency: "EGP",
        created_at: "2026-01-01",
        is_active: true,
        customer_id: "u1",
        conversation_id: null,
        phone: "01099999999",
      },
      {
        id: "phone",
        reference: "PHN",
        status: "pending",
        total: 400,
        currency: "EGP",
        created_at: "2026-02-01",
        is_active: true,
        customer_id: "u2",
        conversation_id: null,
        phone: "+20 10 9999 9999",
      },
    ];
    expect(
      findDuplicateOrderMatch(orders, {
        customerId: "u1",
        conversationIds: ["c1"],
        phones: ["01099999999"],
      }),
    ).toMatchObject({ id: "new-conversation", matchReason: "conversation" });
    expect(
      findDuplicateOrderMatch(orders, {
        customerId: "u1",
        conversationIds: [],
        phones: ["01099999999"],
      }),
    ).toMatchObject({ id: "customer", matchReason: "customer" });
    expect(
      findDuplicateOrderMatch(orders, {
        customerId: "u3",
        conversationIds: [],
        phones: ["01099999999"],
      }),
    ).toMatchObject({ id: "phone", matchReason: "phone" });
  });

  it("parses partial numeric and Arabic values while ignoring malformed fields", () => {
    expect(
      parseConversationOrderFlexible({
        recipientName: " أحمد ",
        phone: "٠١٠١٢٣٤٥٦٧٨",
        shippingAmount: "٧٥ جنيه",
        total: "bad",
        items: [
          { itemName: "حقيبة", quantity: "٢", notes: "تغليف" },
          null,
          "bad",
          { unitPrice: "١٢٥٫٥" },
        ],
      }),
    ).toEqual({
      recipientName: "أحمد",
      phone: "01012345678",
      shippingAmount: 75,
      items: [{ itemName: "حقيبة", quantity: 2, notes: "تغليف" }, { unitPrice: 125.5 }],
    });
    expect(parseConversationOrderFlexible(null)).toEqual({});
    expect(parseConversationOrderFlexible({ items: [{ quantity: "not a number" }] })).toEqual({
      items: [],
    });
  });

  it("builds an Arabic JSON-only extraction prompt with catalog and shipping context", () => {
    const prompt = buildConversationOrderPrompt({
      transcript: "أريد حقيبة حمراء",
      products: [
        {
          id: "p1",
          name: "حقيبة",
          price: 100,
          variants: [{ id: "v1", name: "أحمر", price: 110 }],
        },
      ],
      regions: [{ id: "r1", name: "القاهرة", price: 60 }],
      defaultShippingFee: 75,
      customerName: "أحمد",
    });
    expect(prompt).toContain("JSON فقط");
    expect(prompt).toContain("p1");
    expect(prompt).toContain("75");
    expect(prompt).toContain("سجل المحادثة");
  });
});
