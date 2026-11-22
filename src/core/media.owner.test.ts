import { describe, it, expect } from "vitest";
import { ownerMediaText } from "./media";

describe("ownerMediaText", () => {
  it("passes the owner's voice transcript and image description to the assistant", () => {
    const t = ownerMediaText("شوف ده", [
      { kind: "audio", path: "w/knowledge/t/a.webm", mime: "audio/webm", understood: "الجملة من 6 قطع" },
      { kind: "image", path: "w/knowledge/t/b.png", mime: "image/png", understood: null },
    ]);
    expect(t).toBe("شوف ده\n[رسالة صوتية من صاحب المتجر: الجملة من 6 قطع]\n[صورة لم يمكن فهمها]");
  });
});
