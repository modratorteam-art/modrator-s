import { describe, expect, it } from "vitest";
import { catalogImagePath, isExternalImageUrl, isOwnCatalogPath, validateCatalogImage, MAX_CATALOG_IMAGES, describeItemImages, droppedImages, itemImages, moveImage, normalizeImageList, remainingImageSlots } from "./catalog-image";

describe("catalog image rules", () => {
  it("accepts JPG, PNG and WEBP up to 5MB", () => {
    expect(validateCatalogImage({ type: "image/jpeg", size: 1000 })).toBeNull();
    expect(validateCatalogImage({ type: "image/png", size: 5 * 1024 * 1024 })).toBeNull();
    expect(validateCatalogImage({ type: "image/webp", size: 10 })).toBeNull();
  });
  it("rejects other file types with an Arabic message", () => {
    expect(validateCatalogImage({ type: "application/pdf", size: 10 })).toContain("غير مدعوم");
    expect(validateCatalogImage({ type: "image/gif", size: 10 })).toContain("غير مدعوم");
  });
  it("rejects files over 5MB", () => {
    expect(validateCatalogImage({ type: "image/jpeg", size: 5 * 1024 * 1024 + 1 })).toContain("5 ميجابايت");
  });
  it("stores a relative path, never a URL", () => {
    const p = catalogImagePath("ws1", "image/png", "abc");
    expect(p).toBe("ws1/catalog/abc.png");
    expect(isExternalImageUrl(p)).toBe(false);
  });
  it("treats old http(s) values as external links", () => {
    expect(isExternalImageUrl("https://x.com/a.jpg")).toBe(true);
    expect(isExternalImageUrl("http://x.com/a.jpg")).toBe(true);
  });
  it("only deletes pictures inside the same workspace", () => {
    expect(isOwnCatalogPath("ws1", "ws1/catalog/a.jpg")).toBe(true);
    expect(isOwnCatalogPath("ws1", "ws2/catalog/a.jpg")).toBe(false);
    expect(isOwnCatalogPath("ws1", "https://x.com/ws1/catalog/a.jpg")).toBe(false);
  });
});

describe("multiple product pictures", () => {
  it("allows at least 6 pictures (up to 20)", () => {
    expect(MAX_CATALOG_IMAGES).toBe(20);
    const six = ["a", "b", "c", "d", "e", "f"];
    expect(normalizeImageList(six)).toEqual(six);
  });
  it("caps the list at 20 and drops blanks/duplicates", () => {
    const many = Array.from({ length: 25 }, (_, i) => `p${i}`);
    expect(normalizeImageList(many)).toHaveLength(20);
    expect(normalizeImageList(["a", " ", null, "a", "b"])).toEqual(["a", "b"]);
  });
  it("counts remaining slots including uploads in progress", () => {
    expect(remainingImageSlots(6)).toBe(14);
    expect(remainingImageSlots(18, 2)).toBe(0);
    expect(remainingImageSlots(20, 3)).toBe(0);
  });
  it("makes any picture the cover by moving it first", () => {
    expect(moveImage(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveImage(["a", "b", "c"], 0, 5)).toEqual(["b", "c", "a"]);
  });
  it("lists removed pictures for cleanup", () => {
    expect(droppedImages(["a", "b", "c"], ["c", "a"])).toEqual(["b"]);
  });
  it("falls back to the old single picture", () => {
    expect(itemImages({ image_urls: [], image_url: "x" })).toEqual(["x"]);
    expect(itemImages({ image_urls: ["y", "z"], image_url: "y" })).toEqual(["y", "z"]);
    expect(itemImages({ image_urls: null, image_url: null })).toEqual([]);
  });
  it("describes pictures to the AI without leaking storage paths", () => {
    expect(describeItemImages([])).toBeNull();
    expect(describeItemImages(["ws/catalog/a.jpg", "ws/catalog/b.jpg"])).toBe("2 صورة مرفوعة في صفحة المنتج");
    expect(describeItemImages(["https://x.com/a.jpg", "ws/catalog/b.jpg"])).toBe("https://x.com/a.jpg، و1 صورة مرفوعة في صفحة المنتج");
  });
});
