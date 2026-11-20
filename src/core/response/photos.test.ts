import { describe, expect, it } from "vitest";
import { answerPhotoRequest, isPhotoRequest, MAX_SENT_PHOTOS, photoAttachments, photoOnly } from "./photos";

const item = (n: number, extra: Partial<{ image_urls: string[]; image_url: string | null }> = {}) => ({
  id: "i1", name: "شنطة باسوورد", image_urls: Array.from({ length: n }, (_, k) => `ws1/catalog/p${k}.jpg`), ...extra,
});

describe("product photo requests", () => {
  it("recognises customers asking for pictures", () => {
    for (const m of ["محتاج اشوف صور المنتج", "ممكن صوره", "ابعتلي الصور", "عايز اشوف صورتها", "وصور لو سمحت", "any photos?", "فين صور الشنطة", "ابعتلى الصور", "مش عايز انا ابعتلى الصور", "ورينى الصور"])
      expect(isPhotoRequest(m)).toBe(true);
  });
  it("ignores customers sending their own pictures or unrelated words", () => {
    for (const m of ["هبعتلك صورة الإيصال", "بعتلك صورة التحويل", "عايز اعرف السعر", "بصورة سريعة لو سمحت", "[صورة من العميل: شنطة سوداء]"])
      expect(isPhotoRequest(m)).toBe(false);
  });
  it("sends the real uploaded pictures with a fixed sentence — no links", () => {
    const a = answerPhotoRequest({ item: item(6), itemsCount: 1, workspaceId: "ws1" });
    expect(a.action).toBe("reply");
    if (a.action !== "reply") return;
    expect(a.attachments).toHaveLength(6);
    expect(a.attachments[0]).toEqual({ kind: "image", path: "ws1/catalog/p0.jpg", mime: "image/jpeg" });
    expect(a.body).not.toMatch(/https?:|www\./);
  });
  it(`sends at most ${MAX_SENT_PHOTOS} pictures`, () => {
    expect(photoAttachments(item(20), "ws1")).toHaveLength(10);
  });
  it("never sends another workspace's files or outside links", () => {
    expect(photoAttachments({ id: "i", name: "x", image_urls: ["ws2/catalog/a.jpg", "https://x.com/a.jpg", "ws1/catalog/b.png"] }, "ws1"))
      .toEqual([{ kind: "image", path: "ws1/catalog/b.png", mime: "image/png" }]);
  });
  it("asks which product when several exist and none is identified", () => {
    expect(answerPhotoRequest({ item: null, itemsCount: 3, workspaceId: "ws1" }).action).toBe("clarify");
  });
  it("hands over when the product has no uploaded pictures", () => {
    expect(answerPhotoRequest({ item: item(0), itemsCount: 1, workspaceId: "ws1" }).action).toBe("handoff");
  });
  it("only photo-only messages skip the AI writer", () => {
    expect(photoOnly([])).toBe(true);
    expect(photoOnly(["item_details"])).toBe(true);
    expect(photoOnly(["prices"])).toBe(false);
  });
});

import { validateReply } from "./index";
describe("invented links are never sent", () => {
  it("rejects a placeholder image link the sources don't contain", () => {
    const r = validateReply("ممكن تشوف الصور من هنا: ![شنطة](https://your-image-link-here.com)", [], []);
    expect(r.ok).toBe(false);
    expect(r.issues.join(" ")).toContain("روابط");
  });
  it("rejects bare made-up domains too", () => {
    expect(validateReply("الصور على your-image-link-here.com", [], []).ok).toBe(false);
  });
  it("allows a link that is written in an allowed source", () => {
    const src = [{ id: "item:1", kind: "item" as const, title: "شنطة", body: "الكتالوج: https://shop.example.com/bag" }];
    expect(validateReply("تقدر تشوف الكتالوج هنا https://shop.example.com/bag", src, []).ok).toBe(true);
  });
});
