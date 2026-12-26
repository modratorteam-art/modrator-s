export const mmToPt = 2.83464567;
export const A4 = {
  widthMm: 210,
  heightMm: 297,
  widthPt: 210 * mmToPt,
  heightPt: 297 * mmToPt,
} as const;
export const PAPER_MARGIN_MM = 3;
export const SLOT_GAP_MM = 2;
export const SLOT_WIDTH_MM = 101;
export const SLOT_HEIGHT_MM = 144.5;
export const INNER_MARGIN_MM = 4;
export interface SlotRect {
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
}
export function getSlotRects(): readonly SlotRect[] {
  const x = 3,
    y = 3,
    w = 101,
    h = 144.5;
  return [
    { xMm: x, yMm: y, widthMm: w, heightMm: h },
    { xMm: x + w + 2, yMm: y, widthMm: w, heightMm: h },
    { xMm: x, yMm: y + h + 2, widthMm: w, heightMm: h },
    { xMm: x + w + 2, yMm: y + h + 2, widthMm: w, heightMm: h },
  ];
}
export function getCutLines() {
  return {
    vertical: { xMm: 105, y1Mm: 3, y2Mm: 294 },
    horizontal: { yMm: 148.5, x1Mm: 3, x2Mm: 207 },
  };
}

export interface InvoiceZoneElements {
  logo: boolean;
  companyName: boolean;
  createdAt: boolean;
  printedAt: boolean;
  orderNumber: boolean;
  items: boolean;
  subtotal: boolean;
  shippingAmount: boolean;
  total: boolean;
  supportPhone: boolean;
}

export interface InvoiceZones {
  headerTopY: number;
  logoBox: number;
  logoBottomY: number;
  headerRowCenterY: number;
  headerDividerY: number;
  bodyStartY: number;
  bodyBottomY: number;
  addressBoxHeight: number;
  notesBoxHeight: number;
  productTypeY: number | null;
  subtotalY: number | null;
  shippingY: number | null;
  totalBoxY: number | null;
  totalBoxTopY: number | null;
  totalBoxHeight: number;
  footerLineY: number;
}

export function computeInvoiceZones(input: {
  y: number;
  h: number;
  elements: InvoiceZoneElements;
  hasLogo: boolean;
  hasFooter: boolean;
}): InvoiceZones {
  const { y, h, elements, hasLogo, hasFooter } = input;
  const headerTopY = y + h - 4;
  const logoBox = 12 * mmToPt;
  const logoBottomY = hasLogo ? headerTopY - logoBox : headerTopY;
  const headerRowHeight = hasLogo
    ? logoBox
    : elements.orderNumber
      ? 24
      : elements.companyName
        ? 18
        : 0;
  const headerRowCenterY = headerTopY - headerRowHeight / 2;
  const headerDividerY = headerTopY - headerRowHeight - 5;
  const bodyStartY = headerDividerY - 12;

  const addressBoxHeight = 120;
  const notesBoxHeight = 40;

  const footerLineY = hasFooter ? y + 18 : y;
  let reservedTopY = footerLineY;

  const totalBoxHeight = 42;
  let totalBoxY: number | null = null;
  let totalBoxTopY: number | null = null;
  if (elements.total) {
    totalBoxY = reservedTopY + 7;
    totalBoxTopY = totalBoxY + totalBoxHeight;
    reservedTopY = totalBoxTopY;
  }

  let shippingY: number | null = null;
  if (elements.shippingAmount) {
    shippingY = reservedTopY + 7;
    reservedTopY = shippingY + 12;
  }

  let subtotalY: number | null = null;
  if (elements.subtotal) {
    subtotalY = reservedTopY + 6;
    reservedTopY = subtotalY + 12;
  }

  let productTypeY: number | null = null;
  if (elements.items) {
    productTypeY = reservedTopY + 6;
    reservedTopY = productTypeY + 17;
  }

  const bodyBottomY = reservedTopY + 8;

  return {
    headerTopY,
    logoBox,
    logoBottomY,
    headerRowCenterY,
    headerDividerY,
    bodyStartY,
    bodyBottomY,
    addressBoxHeight,
    notesBoxHeight,
    productTypeY,
    subtotalY,
    shippingY,
    totalBoxY,
    totalBoxTopY,
    totalBoxHeight,
    footerLineY,
  };
}
