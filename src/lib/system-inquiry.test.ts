import { describe, expect, it, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { answerInquiry, focusedLookups } from "./system-inquiry.server";

vi.mock("ai", () => ({ streamText: () => ({ text: Promise.resolve(JSON.stringify({ markdown_text: "البوت كان محتاج يعرف الكمية؛ عدل بطاقة السعر", diagnosis: { inquiry_type: "bot_reply", problem_type: "missing_data", root_cause: "الكمية ناقصة", item_updates: [{ item_name: "شنطة", what: "السعر", suggested: "300 جنيه" }], report: {} } })), usage: Promise.resolve({ inputTokens: 10, outputTokens: 10 }) }) }));
vi.mock("@/core/ai/lovable.server", () => ({ resolveAi: async () => ({ provider: "test", model: "test", client: { responses: () => ({}) } }) }));

const realId = "11111111-1111-4111-8111-111111111111";
const testId = "22222222-2222-4222-8222-222222222222";
const ws = "33333333-3333-4333-8333-333333333333";

/** Exercise the real PostgREST query builder with a tiny read-only HTTP fixture. */
function fixture() {
  const requests: URL[] = [];
  const conversations = [
    { id: testId, workspace_id: ws, system: "ecommerce", is_test: true, customer_id: "test-customer", last_message_at: "2026-11-24T10:00:00Z", customers: { name: "سارة", phone: "01012345678" }, status: "open", auto_reply_paused: false, pause_reason: null },
    { id: realId, workspace_id: ws, system: "ecommerce", is_test: false, customer_id: "real-customer", last_message_at: "2026-11-23T10:00:00Z", customers: { name: "سارة", phone: "01012345678" }, status: "needs_human", auto_reply_paused: true, pause_reason: "يجب إنهاء المحادثة للتدخل البشري" },
  ];
  const db = createClient<Database>("https://fixture.invalid", "public-fixture-key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
      requests.push(url);
      const table = url.pathname.split("/").pop();
      let rows: Record<string, unknown>[] = table === "conversations" ? conversations : table === "customers" ? conversations.map((c) => ({ id: c.customer_id, name: c.customers.name, phone: c.customers.phone, workspace_id: ws, system: "ecommerce", is_test: c.is_test })) : table === "messages" ? conversations.map((c) => ({ conversation_id: c.id, workspace_id: ws, direction: "inbound", body: "سعر الجملة كام", created_at: c.last_message_at, conversations: c })) : [];
      for (const [key, filter] of url.searchParams) {
        if (filter.startsWith("eq.")) rows = rows.filter((r) => String(key.startsWith("conversations.") ? (r["conversations"] as Record<string, unknown> | undefined)?.[key.split(".")[1] ?? ""] : r[key]) === filter.slice(3));
        if (filter.startsWith("in.(")) rows = rows.filter((r) => filter.slice(4, -1).split(",").includes(String(r[key])));
      }
      const limit = url.searchParams.get("limit");
      if (limit) rows = rows.slice(0, Number(limit));
      const single = new Headers(init?.headers).get("accept")?.includes("application/vnd.pgrst.object+json");
      return new Response(JSON.stringify(single ? rows[0] ?? null : rows), { status: 200, headers: { "content-type": "application/json" } });
    } },
  });
  return { db, requests };
}

describe("assistant focus isolation", () => {
  it("screenshot duplicate snippets vote only for the real conversation", async () => {
    const { db, requests } = fixture();
    const focus = await focusedLookups(db, ws, "ecommerce", "", [], { hints: { names: [], phones: [], snippets: ["سعر الجملة كام"] } });
    expect(focus["focus_conversation_id"]).toEqual({ available: true, rows: realId });
    const voteVerification = requests.find((r) => r.pathname.endsWith("/conversations") && r.searchParams.has("id"));
    expect(voteVerification?.searchParams.get("is_test")).toBe("eq.false");
    expect(focus[`conversation_${testId}`]).toBeUndefined();
  });
  it.each(["سارة", "01012345678", ""])("name/phone/latest path %s stays real", async (question) => {
    const { db, requests } = fixture();
    const focus = await focusedLookups(db, ws, "ecommerce", question);
    expect(focus["focus_conversation_id"]).toEqual({ available: true, rows: realId });
    expect(requests.filter((r) => r.pathname.endsWith("/conversations")).every((r) => r.searchParams.get("is_test") === "eq.false")).toBe(true);
  });
  it("a persisted test focus is rejected before its child records are read", async () => {
    const { db, requests } = fixture();
    const focus = await focusedLookups(db, ws, "ecommerce", "", [], { threadFocus: testId });
    expect(focus["focus_conversation_id"]).toEqual({ available: true, rows: null });
    expect(requests.some((r) => r.searchParams.get("conversation_id") === `eq.${testId}`)).toBe(false);
  });
  it("explicit test diagnosis permits only the requested test conversation", async () => {
    const { db } = fixture();
    const focus = await focusedLookups(db, ws, "ecommerce", `افحص محادثة تجريبية ${testId}`);
    expect(focus["focus_conversation_id"]).toEqual({ available: true, rows: testId });
  });
  it("objection answers discard the earlier diagnosis and all proposed edits", async () => {
    const { db } = fixture();
    const focus = await focusedLookups(db, ws, "ecommerce", realId);
    const answer = await answerInquiry({ sys: "ecommerce", history: [{ role: "assistant", text: "الكمية ناقصة؛ عدل بطاقة السعر" }], question: "مش هو ده اللي حصل", imageUrl: null, context: { focused: focus } });
    expect(answer.diagnosis).toBeNull();
    expect(answer.markdown).toContain("سارة");
    expect(answer.markdown).toContain("سعر الجملة كام");
    expect(answer.markdown).toContain("يجب إنهاء المحادثة للتدخل البشري");
    expect(answer.markdown).not.toContain("الكمية ناقصة");
  });
  it("a first diagnosis overrides an AI quantity guess with the recorded cancellation", async () => {
    const { db } = fixture();
    const focus = await focusedLookups(db, ws, "ecommerce", realId);
    const section = focus[`conversation_${realId}`];
    if (!section?.available || !section.rows || typeof section.rows !== "object") throw new Error("Real conversation was not selected");
    const rows = section.rows as Record<string, unknown>;
    rows["drafts"] = [{ body: "السعر 250 جنيه", status: "cancelled", hold_reason: "stale auto reply cancelled: newer inbound", created_at: "2026-11-23T10:00:03Z" }];
    const answer = await answerInquiry({ sys: "ecommerce", history: [], question: "ليه مردتش على العميل ده؟", imageUrl: null, context: { focused: focus } });
    expect(answer.diagnosis?.problem_type).toBe("system_intervention");
    expect(answer.diagnosis?.root_cause).toContain("newer inbound");
    expect(answer.diagnosis?.item_updates).toEqual([]);
    expect(answer.markdown.split("\n")[1]).toContain("newer inbound");
    expect(answer.markdown).not.toContain("كان محتاج يعرف الكمية");
  });
});