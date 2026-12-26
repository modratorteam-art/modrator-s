import { describe, expect, it } from "vitest";
import {
  DEFAULT_INVOICE_ELEMENTS,
  invoiceLogoPath,
  resolveInvoiceSettings,
  validateInvoiceLogo,
  isOwnInvoiceLogoPath,
} from "./settings";
describe("invoice settings", () => {
  it("defaults to workspace name", () => {
    const s = resolveInvoiceSettings(undefined, "متجرنا");
    expect(s.company_name).toBe("متجرنا");
    expect(s.elements).toEqual(DEFAULT_INVOICE_ELEMENTS);
  });
  it("rejects external, traversal, and another workspace logo paths", () => {
    expect(() => {
      if (
        !isOwnInvoiceLogoPath(
          "00000000-0000-0000-0000-000000000000",
          "https://example.com/logo.png",
        )
      )
        throw new Error("rejected");
    }).toThrow();
    expect(() => {
      if (
        !isOwnInvoiceLogoPath(
          "00000000-0000-0000-0000-000000000000",
          "00000000-0000-0000-0000-000000000001/../invoice/x.png",
        )
      )
        throw new Error("rejected");
    }).toThrow();
    expect(() => {
      if (
        !isOwnInvoiceLogoPath(
          "00000000-0000-0000-0000-000000000000",
          "00000000-0000-0000-0000-000000000001/invoice/x.png",
        )
      )
        throw new Error("rejected");
    }).toThrow();
  });
  it("validates logo", () => {
    expect(() => validateInvoiceLogo({ type: "image/gif", size: 1 })).toThrow();
    expect(() => validateInvoiceLogo({ type: "image/png", size: 2 * 1024 * 1024 + 1 })).toThrow();
    expect(
      invoiceLogoPath(
        "00000000-0000-0000-0000-000000000000",
        "image/png",
        "00000000-0000-0000-0000-000000000001",
      ),
    ).toContain("/invoice/00000000-0000-0000-0000-000000000001.png");
  });
});
