// Pure conversation-context formatting shared by live replies and the sandbox.
export const RECENT_MESSAGE_LIMIT = 10;
export interface ConversationMessage { direction: "inbound" | "outbound"; body: string }

/** Latest 10 prior customer/system messages, oldest first, followed by the current customer message. */
export function conversationPrompt(message: string, recentMessages: ConversationMessage[] = []): string {
  const history = recentMessages
    .filter((m) => m.body.trim())
    .slice(-RECENT_MESSAGE_LIMIT)
    .map((m) => `- ${m.direction === "outbound" ? "النظام" : "العميل"}: ${m.body.trim().slice(0, 2000)}`)
    .join("\n");
  return `${history ? `سياق المحادثة السابقة (آخر ${RECENT_MESSAGE_LIMIT} رسائل، الأقدم أولًا):\n${history}\n\n` : ""}رسالة العميل الحالية: ${message}`;
}
