import { describe, expect, it } from "vitest";
import { attachmentNotes, infoAttachments, mergeAttachments } from "./media";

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

describe("mergeAttachments", () => {
  it("keeps old media and adds new without duplicating paths", () => {
    const a = { kind: "image", path: "w/guidance/e/a.jpg", mime: "image/jpeg" };
    const b = { kind: "audio", path: "w/guidance/e/b.webm", mime: "audio/webm" };
    expect(mergeAttachments([a], [a, b]).map((x) => x.path)).toEqual([a.path, b.path]);
    expect(mergeAttachments(null, [b])).toHaveLength(1);
  });
});
