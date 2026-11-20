import { describe, expect, it } from "vitest";
import { parseConflictAlert, approvedConflictBody } from "./conflict-alert";

describe("source conflict review", () => {
  const alert = { detected: true, reason: "مدتان مختلفتان لنفس المنتج", reply_a: "14 يوم", reply_b: "7 أيام", source_a: "guidance:a", source_b: "guidance:b" };
  it("captures a genuine detected contradiction", () => {
    expect(parseConflictAlert(alert, [{ id: "guidance:a" }, { id: "guidance:b" }])).toEqual(alert);
  });
  it("never persists a fabricated source reference", () => {
    expect(parseConflictAlert(alert, [])?.source_a).toBeUndefined();
  });
  it("ignores alerts without detection", () => {
    expect(parseConflictAlert({ ...alert, detected: false }, [])).toBeNull();
  });
  it("approves the edited first reply", () => expect(approvedConflictBody("a", "30 يوم", "7 أيام", "")).toBe("30 يوم"));
  it("approves the edited second reply", () => expect(approvedConflictBody("b", "14 يوم", "21 يوم", "")).toBe("21 يوم"));
  it("uses the owner's unified answer instead of concatenating conflicting facts", () => expect(approvedConflictBody("merge", "14 يوم", "7 أيام", "14 يوم للمنتج غير المستخدم")).toBe("14 يوم للمنتج غير المستخدم"));
  it("rejects an empty unified answer", () => expect(() => approvedConflictBody("merge", "14 يوم", "7 أيام", " ")).toThrow());
});