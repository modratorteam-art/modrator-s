import { describe, expect, it } from "vitest";
import { attachmentNotes, infoAttachments } from "./media";

const img = { kind: "image", path: "ws/guidance/ecommerce/a.jpg", mime: "image/jpeg", understood: "جدول مقاسات" };
describe("merge info attachments", () => {
  it("sends only this workspace's approved files, deduplicated", () => {
    const r = infoAttachments([{ attachments: [img, img] }, { attachments: [{ kind: "image", path: "other/guidance/ecommerce/b.jpg", mime: "image/jpeg" }] }], "ws", "ecommerce");
    expect(r).toEqual([{ kind: "image", path: "ws/guidance/ecommerce/a.jpg", mime: "image/jpeg" }]);
  });
  it("AI reads the understood content, not the path", () => {
    expect(attachmentNotes([img])[0]).toBe("صورة مرفقة سترسل للعميل: جدول مقاسات");
  });
});
