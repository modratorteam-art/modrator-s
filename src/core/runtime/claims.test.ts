import { describe, expect, it } from "vitest";
import { extractPricesFromText, normalizeDigits, SAFE_PRICE, verifyClaims } from "./claims";

const facts = { prices: [70, 70.5, 1250], numbers: [], phones: [], deliveryPromise: null };

describe("multilingual price extraction", () => {
  it("normalizes Arabic and Persian digits and separators", () => {
    expect(normalizeDigits("٧٠٫٥ ۱٬۲۵۰")).toBe("70.5 1,250");
  });

  it.each([
    "70 ج", "70ج", "٧٠ ج", "70 جنيه", "70 جنيه مصري", "70 جنيه مصرى", "70 ج.م", "70 جم",
    "70 EGP", "EGP 70", "70 LE", "L.E. 70", "70 pounds", "70.50 ج", "1,250 ج.م",
    "70 e.g.p.", "e.g.p. 70", "70 £", "$70", "70 egyptian pounds", "70 جنيهًا", "70 جنيها", "70 جنيهات",
  ])("extracts a price from %s", (text) => {
    expect(extractPricesFromText(text)).toHaveLength(1);
  });

  it("keeps only unique finite nonnegative parsed prices", () => {
    expect(extractPricesFromText("70 ج، 70 جنيه، 70.5 جنيه، -4 جنيه")).toEqual([70, 70.5]);
  });

  it.each(["70 جرام", "70 جهاز"]) ("does not parse non-currency word %s", (text) => {
    expect(extractPricesFromText(text)).toEqual([]);
  });

  it("uses identical price parsing rules to validate replies", () => {
    const accepted = verifyClaims("السعر ٧٠ ج", facts);
    expect(accepted.text).toBe("السعر 70 ج");
    expect(accepted.issues).toEqual([]);
    const rejected = verifyClaims("السعر 71 جنيه", facts);
    expect(rejected.text).toContain(SAFE_PRICE);
    expect(rejected.issues[0]?.kind).toBe("price");
    expect(verifyClaims("السعر -4 ج", facts).text).toContain(SAFE_PRICE);
  });
});
