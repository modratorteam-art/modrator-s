import { describe, expect, it } from "vitest";
import { autoResumeOnReply, pauseReasonFor, FOLLOWUP_PAUSE_REASON } from "./followup";

describe("resume after follow-up handover", () => {
  const paused = { auto_reply_paused: true, pause_reason: FOLLOWUP_PAUSE_REASON };
  it("customer message after a follow-up timeout resumes auto replies", () => expect(autoResumeOnReply(paused, "customer_message")).toBe(true));
  it("a manual/other pause stays paused when the customer writes", () => expect(autoResumeOnReply({ auto_reply_paused: true, pause_reason: null }, "customer_message")).toBe(false));
  it("another timeout never resumes", () => expect(autoResumeOnReply(paused, "timeout")).toBe(false));
  it("only a timeout-driven handover is marked as follow-up pause", () => {
    expect(pauseReasonFor("timeout")).toBe(FOLLOWUP_PAUSE_REASON);
    expect(pauseReasonFor("customer_message")).toBeNull();
  });
});
