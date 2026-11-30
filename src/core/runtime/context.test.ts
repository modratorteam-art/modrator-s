import { describe, expect, it } from "vitest";
import { conversationPrompt, RECENT_MESSAGE_LIMIT, type ConversationMessage } from "./context";

describe("conversation context", () => {
  it("keeps only the latest 10 customer and system messages in chronological order", () => {
    const messages: ConversationMessage[] = Array.from({ length: 12 }, (_, i) => ({ direction: i % 2 ? "outbound" : "inbound", body: `رسالة ${i + 1}` }));
    const prompt = conversationPrompt("جملة", messages);
    expect(RECENT_MESSAGE_LIMIT).toBe(10);
    expect(prompt).not.toContain("رسالة 1\n");
    expect(prompt).not.toContain("رسالة 2\n");
    expect(prompt.indexOf("رسالة 3")).toBeLessThan(prompt.indexOf("رسالة 12"));
    expect(prompt).toContain("رسالة العميل الحالية: جملة");
  });

  it("labels both sides so a one-word variant answer follows the system's product question", () => {
    const prompt = conversationPrompt("جملة", [
      { direction: "inbound", body: "بكام شنطة باسوورد؟" },
      { direction: "outbound", body: "تحب تعرف سعر جملة ولا قطاعي؟" },
    ]);
    expect(prompt).toContain("- العميل: بكام شنطة باسوورد؟");
    expect(prompt).toContain("- النظام: تحب تعرف سعر جملة ولا قطاعي؟");
    expect(prompt.trim().endsWith("رسالة العميل الحالية: جملة")).toBe(true);
  });
});
