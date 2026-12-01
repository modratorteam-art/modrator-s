import { describe, expect, it } from "vitest";
import { pickImages, stripLinks, wantsImages } from "./images";

const product = { images: ["w/catalog/a.jpg", "w/catalog/b.jpg"] };

describe("reply pictures", () => {
  it("detects a general request for pictures", () => {
    expect(wantsImages("طب ممكن تورينى الصور")).toBe(true);
    expect(wantsImages("ابعتلى صورة")).toBe(true);
    expect(wantsImages("بكام")).toBe(false);
  });
  it("sends the product pictures for a general request", () => expect(pickImages(product, null)).toEqual(product.images));
  it("sends the variant picture when the variant has one", () => expect(pickImages(product, { image: "w/catalog/v.jpg" })).toEqual(["w/catalog/v.jpg"]));
  it("falls back to the product pictures when the variant has none", () => expect(pickImages(product, { image: null })).toEqual(product.images));
  it("never shows links to the customer", () => {
    const t = stripLinks("اتفضل الصور:\n![شنطة](https://x.com/a.jpg)\n1.\n2.\nشوف https://x.com/b.jpg");
    expect(t).not.toContain("http");
    expect(t).not.toMatch(/^\s*1\./m);
  });
});
