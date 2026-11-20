import { describe, expect, it } from "vitest";
import { replyState } from "./sandbox";

describe("test-chat reply states", () => {
  it("failed engine event shows failed", () => expect(replyState("failed", undefined)).toBe("failed"));
  it("failed send shows failed", () => expect(replyState("processed", "send_failed")).toBe("failed"));
  it("cancelled draft shows rejected", () => expect(replyState("processed", "cancelled")).toBe("rejected"));
  it("draft waiting for approval shows needs review", () => expect(replyState("processed", "needs_review")).toBe("needs_review"));
  it("simulated send shows ready", () => expect(replyState("processed", "simulated_sent")).toBe("ready"));
  it("no event yet shows processing", () => expect(replyState(undefined, undefined)).toBe("processing"));
});
