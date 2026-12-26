import { describe, expect, it } from "vitest";
import {
  computeInvoiceZones,
  getCutLines,
  getSlotRects,
  INNER_MARGIN_MM,
  mmToPt,
  SLOT_HEIGHT_MM,
  SLOT_WIDTH_MM,
} from "./layout";

describe("invoice layout", () => {
  it("has four equal non-overlapping slots", () => {
    const slots = getSlotRects();
    expect(slots).toHaveLength(4);
    expect(new Set(slots.map((slot) => slot.widthMm))).toHaveLength(1);
    expect(
      slots.every((slot) => slot.widthMm === SLOT_WIDTH_MM && slot.heightMm === SLOT_HEIGHT_MM),
    ).toBe(true);
    expect(slots[0]!.xMm + slots[0]!.widthMm).toBeLessThanOrEqual(slots[1]!.xMm);
    expect(slots[0]!.yMm + slots[0]!.heightMm).toBeLessThanOrEqual(slots[2]!.yMm);
  });
  it("keeps cut lines centered in the gaps", () => {
    const lines = getCutLines();
    expect(lines.vertical.xMm).toBe(105);
    expect(lines.horizontal.yMm).toBe(148.5);
    expect(lines.vertical.y1Mm).toBeGreaterThan(0);
    expect(lines.horizontal.x2Mm).toBeLessThan(210);
  });

  it("keeps all enabled invoice zones ordered without overlap", () => {
    const innerHeightPt = (SLOT_HEIGHT_MM - INNER_MARGIN_MM * 2) * mmToPt;
    const zones = computeInvoiceZones({
      y: 20,
      h: innerHeightPt,
      hasLogo: true,
      hasFooter: true,
      elements: {
        logo: true,
        companyName: true,
        createdAt: true,
        printedAt: true,
        orderNumber: true,
        items: true,
        subtotal: true,
        shippingAmount: true,
        total: true,
        supportPhone: true,
      },
    });
    expect(zones.headerDividerY).toBeLessThan(zones.logoBottomY);
    expect(zones.bodyStartY).toBeLessThan(zones.headerDividerY);
    expect(zones.bodyStartY).toBeGreaterThan(zones.bodyBottomY);
    expect(zones.bodyStartY - zones.bodyBottomY).toBeGreaterThanOrEqual(140);
    expect(zones.addressBoxHeight).toBe(120);
    expect(zones.notesBoxHeight).toBe(40);
    expect(zones.bodyBottomY).toBeGreaterThan(zones.productTypeY!);
    expect(zones.productTypeY!).toBeGreaterThan(zones.subtotalY!);
    expect(zones.subtotalY!).toBeGreaterThan(zones.shippingY!);
    expect(zones.shippingY!).toBeGreaterThan(zones.totalBoxTopY!);
    expect(zones.totalBoxTopY!).toBeGreaterThan(zones.totalBoxY!);
    expect(zones.totalBoxY!).toBeGreaterThan(zones.footerLineY);
  });

  it("keeps the header divider below the logo when dates and summary are hidden", () => {
    const innerHeightPt = (SLOT_HEIGHT_MM - INNER_MARGIN_MM * 2) * mmToPt;
    const zones = computeInvoiceZones({
      y: 20,
      h: innerHeightPt,
      hasLogo: true,
      hasFooter: false,
      elements: {
        logo: true,
        companyName: true,
        createdAt: false,
        printedAt: false,
        orderNumber: true,
        items: false,
        subtotal: false,
        shippingAmount: false,
        total: false,
        supportPhone: false,
      },
    });
    expect(zones.headerDividerY).toBeLessThan(zones.logoBottomY);
    expect(zones.addressBoxHeight).toBe(120);
    expect(zones.notesBoxHeight).toBe(40);
  });
});
