import { describe, expect, it } from "vitest";
import { ProcessingRegistry, SupersededRunError, abortable, combinedText, nextPendingInbound, unansweredInbound } from "./queue";

const m = (id: string, direction: string, body = id) => ({ id, direction, body });

describe("consecutive customer messages", () => {
  it("three messages in a row become one combined question", () => {
    const t = [m("o1", "outbound"), m("a", "inbound", "عايز أسأل"), m("b", "inbound", "عن السعر"), m("c", "inbound", "بتاع الشنطة")];
    expect(unansweredInbound(t, "c").map((x) => x.id)).toEqual(["a", "b", "c"]);
    expect(combinedText(unansweredInbound(t, "c"))).toBe("عايز أسأل\nعن السعر\nبتاع الشنطة");
  });

  it("a message arriving while a reply is being sent never cancels that reply", () => {
    const reg = new ProcessingRegistry();
    const run = reg.start("conv");
    run.markNoReturn();
    expect(reg.interrupt("conv")).toBe("protected");
    expect(run.signal.aborted).toBe(false);
  });

  it("a message arriving before sending cancels the AI call early", async () => {
    const reg = new ProcessingRegistry();
    const run = reg.start("conv");
    const call = abortable(run.signal, () => new Promise<string>(() => undefined));
    expect(reg.interrupt("conv")).toBe("aborted");
    await expect(call).rejects.toBeInstanceOf(SupersededRunError);
  });

  it("the queue picks up the newest unanswered message and never drops one", () => {
    const t = [m("a", "inbound"), m("r", "outbound"), m("b", "inbound"), m("c", "inbound")];
    expect(nextPendingInbound(t, new Set(["a"]))?.id).toBe("c");
    expect(nextPendingInbound(t, new Set(["c"]))).toBeNull();
    expect(nextPendingInbound([...t, m("r2", "outbound")], new Set())).toBeNull();
  });

  it("a finished or failed run frees the conversation", () => {
    const reg = new ProcessingRegistry();
    const run = reg.start("conv");
    run.finish();
    expect(reg.active("conv")).toBeNull();
    expect(reg.interrupt("conv")).toBe("idle");
  });
});
