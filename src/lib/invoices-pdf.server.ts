import {
  PDFDocument,
  rgb,
  StandardFonts,
  type PDFImage,
  type PDFFont,
} from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import {
  A4,
  computeInvoiceZones,
  getCutLines,
  getSlotRects,
  mmToPt,
  INNER_MARGIN_MM,
} from "@/core/invoices/layout";
import { sanitizePdfText, splitVisualBidiRuns, wrapAndClampText } from "@/core/invoices/arabic-text";
import { fmtMoney, ORDER_STATUS } from "@/lib/format";
import type { InvoiceSettings } from "@/core/invoices/settings";

export type InvoiceOrder = {
  id: string;
  reference: string | null;
  created_at: string;
  recipient_name: string | null;
  phone: string | null;
  shipping_city: string | null;
  shipping_address: string | null;
  subtotal: number | null;
  shipping_amount: number | null;
  total: number | null;
  currency: string;
  notes: string | null;
  customers: { name: string; alternate_phone: string | null } | null;
  order_items: { item_name: string; quantity: number }[];
  status: string;
  printed_at?: string | null;
};

const ink = rgb(0.12, 0.16, 0.22);
const muted = rgb(0.278, 0.333, 0.4);
const cut = rgb(0.58, 0.64, 0.72);
const orderBar = rgb(0.945, 0.96, 0.976);
const mm = mmToPt;

function isPng(bytes: Uint8Array): boolean {
  return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
}
function safeWidth(font: PDFFont, text: string, size: number): number {
  try {
    return font.widthOfTextAtSize(text, size);
  } catch {
    return 0;
  }
}

function fmtAmountOnly(v: number | null | undefined): string {
  if (v == null) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 }).format(v);
}

function fmtCompactDate(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  const yy = String(d.getFullYear()).slice(-2);
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? "م" : "ص";
  const hours12 = hours24 % 12 || 12;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${yy} ${pad(hours12)}:${pad(d.getMinutes())} ${period}`;
}

function formatProductTypeSummary(items: { item_name: string; quantity: number }[]): string {
  if (items.length === 0) return "—";
  const first = items[0]!;
  if (items.length === 1) {
    return first.quantity > 1 ? `${first.item_name} × ${first.quantity}` : first.item_name;
  }
  const second = items[1]!;
  const base = `${first.item_name}، ${second.item_name}`;
  return items.length > 2 ? `${base} (+${items.length - 2})` : base;
}

export async function buildInvoicesPdf(input: {
  orders: InvoiceOrder[];
  settings: InvoiceSettings;
  logoBytes?: Uint8Array | null;
  printedAt: string;
  fonts?: { regular: Uint8Array; bold: Uint8Array };
}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  let regular = await doc.embedFont(StandardFonts.Helvetica);
  let bold = await doc.embedFont(StandardFonts.HelveticaBold);
  if (input.fonts) {
    regular = await doc.embedFont(input.fonts.regular, { subset: false });
    bold = await doc.embedFont(input.fonts.bold, { subset: false });
  }
  let logo: PDFImage | null = null;
  if (input.logoBytes && input.settings.elements.logo) {
    try {
      logo = isPng(input.logoBytes)
        ? await doc.embedPng(input.logoBytes)
        : await doc.embedJpg(input.logoBytes);
    } catch {
      logo = null;
    }
  }

  for (let pageIndex = 0; pageIndex < input.orders.length; pageIndex += 4) {
    const page = doc.addPage([A4.widthPt, A4.heightPt]);
    const lines = getCutLines();
    page.drawLine({
      start: { x: lines.vertical.xMm * mm, y: lines.vertical.y1Mm * mm },
      end: { x: lines.vertical.xMm * mm, y: lines.vertical.y2Mm * mm },
      thickness: 0.4,
      color: cut,
      dashArray: [2, 2],
    });
    page.drawLine({
      start: { x: lines.horizontal.x1Mm * mm, y: A4.heightPt - lines.horizontal.yMm * mm },
      end: { x: lines.horizontal.x2Mm * mm, y: A4.heightPt - lines.horizontal.yMm * mm },
      thickness: 0.4,
      color: cut,
      dashArray: [2, 2],
    });
    for (const [index, order] of input.orders.slice(pageIndex, pageIndex + 4).entries()) {
      const slot = getSlotRects()[index];
      if (!slot) continue;
      const sx = slot.xMm * mm;
      const sy = A4.heightPt - (slot.yMm + slot.heightMm) * mm;
      const x = sx + INNER_MARGIN_MM * mm;
      const y = sy + INNER_MARGIN_MM * mm;
      const w = 93 * mm;
      const h = 136.5 * mm;
      const hasSupport = Boolean(input.settings.elements.supportPhone && input.settings.support_phone);
      const hasCreated = Boolean(input.settings.elements.createdAt);
      const hasPrinted = Boolean(input.settings.elements.printedAt);
      const hasFooter = hasSupport || hasCreated || hasPrinted;
      const zones = computeInvoiceZones({
        y,
        h,
        elements: input.settings.elements,
        hasLogo: Boolean(logo),
        hasFooter,
      });
      const bodyBottomY = zones.bodyBottomY;
      page.drawRectangle({
        x: sx,
        y: sy,
        width: slot.widthMm * mm,
        height: slot.heightMm * mm,
        borderWidth: 0.9,
        borderColor: ink,
      });

      const measureRun = (text: string, size: number, font: PDFFont): number =>
        safeWidth(font, text, size);
      const measure = (
        value: string,
        size: number,
        font: PDFFont,
        direction: "rtl" | "ltr" = "rtl",
      ): number =>
        splitVisualBidiRuns(value, direction).reduce(
          (sum, run) => sum + measureRun(run.text, size, font),
          0,
        );
      const drawLogical = (
        value: string,
        atX: number,
        atY: number,
        size: number,
        font: PDFFont,
        direction: "rtl" | "ltr" = "rtl",
        color = ink,
      ) => {
        let cursorX = atX;
        for (const run of splitVisualBidiRuns(value, direction)) {
          try {
            page.drawText(run.text, { x: cursorX, y: atY, size, font, color });
          } catch {
            /* unsupported glyphs are ignored safely */
          }
          cursorX += measureRun(run.text, size, font);
        }
      };
      const drawRight = (
        value: string,
        atY: number,
        size: number,
        font: PDFFont,
        direction: "rtl" | "ltr" = "rtl",
        color = ink,
        rightEdge = x + w,
      ) => {
        const drawX = rightEdge - measure(value, size, font, direction);
        drawLogical(value, drawX, atY, size, font, direction, color);
      };
      const drawMoneyRow = (label: string, amount: string, atY: number, size: number, font: PDFFont) => {
        drawRight(label, atY, size, font, "rtl", muted);
        drawLogical(amount, x, atY, size, font, "ltr", ink);
      };
      const drawSectionDivider = (atY: number) => {
        page.drawLine({
          start: { x, y: atY },
          end: { x: x + w, y: atY },
          thickness: 0.4,
          color: cut,
        });
      };
      const wrapped = (
        value: string,
        maxWidth: number,
        maxLines: number,
        size: number,
        font: PDFFont,
      ): string[] => wrapAndClampText(value, maxWidth, maxLines, (line) => measure(line, size, font));
      const drawWrappedRight = (
        value: string,
        atY: number,
        maxLines: number,
        size: number,
        font: PDFFont,
        color = ink,
        lineGap = 4.5,
      ): number => {
        let nextY = atY;
        for (const line of wrapped(value, w, maxLines, size, font)) {
          if (nextY < bodyBottomY) break;
          drawRight(line, nextY, size, font, "rtl", color);
          nextY -= size + lineGap;
        }
        return nextY;
      };

      const orderBadgeMaxW = input.settings.elements.orderNumber ? 104 : 0;
      const reference = `#${sanitizePdfText(order.reference ?? order.id.slice(0, 8))}`;
      const badgeTextSize = 13.5;
      const badgeW = input.settings.elements.orderNumber
        ? Math.min(orderBadgeMaxW, Math.max(58, measure(reference, badgeTextSize, bold, "ltr") + 14))
        : 0;
      const badgeH = 22;

      if (input.settings.elements.orderNumber) {
        const badgeY = zones.headerRowCenterY - badgeH / 2;
        page.drawRectangle({
          x,
          y: badgeY,
          width: badgeW,
          height: badgeH,
          color: orderBar,
        });
        page.drawLine({
          start: { x, y: badgeY },
          end: { x: x + badgeW, y: badgeY },
          thickness: 1,
          color: ink,
        });
        const refClipped =
          wrapAndClampText(reference, badgeW - 8, 1, (line) =>
            measure(line, badgeTextSize, bold, "ltr"),
          )[0] ?? reference;
        drawLogical(
          refClipped,
          x + (badgeW - measure(refClipped, badgeTextSize, bold, "ltr")) / 2,
          badgeY + 6,
          badgeTextSize,
          bold,
          "ltr",
          ink,
        );
      }

      if (logo) {
        const scale = Math.min(zones.logoBox / logo.width, zones.logoBox / logo.height);
        const drawW = logo.width * scale;
        const drawH = logo.height * scale;
        page.drawImage(logo, {
          x: x + w - zones.logoBox + (zones.logoBox - drawW) / 2,
          y: zones.logoBottomY + (zones.logoBox - drawH) / 2,
          width: drawW,
          height: drawH,
        });
      }

      if (input.settings.elements.companyName) {
        const leftReserve = badgeW > 0 ? badgeW + 6 : 0;
        const rightReserve = logo ? zones.logoBox + 6 : 0;
        const companyW = Math.max(40, w - leftReserve - rightReserve);
        const companyRightX = x + w - rightReserve;
        const company =
          wrapAndClampText(input.settings.company_name, companyW, 1, (line) =>
            measure(line, 12.5, bold),
          )[0] ?? "";
        drawRight(company, zones.headerRowCenterY - 4.5, 12.5, bold, "rtl", ink, companyRightX);
      }

      page.drawLine({
        start: { x, y: zones.headerDividerY },
        end: { x: x + w, y: zones.headerDividerY },
        thickness: 0.6,
        color: cut,
      });

      let yy = zones.bodyStartY;
      if (input.settings.elements.status) {
        if (yy >= bodyBottomY) {
          const status = wrapped(`الحالة: ${ORDER_STATUS[order.status] ?? order.status}`, w, 1, 9, regular)[0] ?? "";
          drawRight(status, yy, 9, regular, "rtl", muted);
        }
        yy -= 14;
      }
      if (input.settings.elements.customerName) {
        yy -= 3;
        yy = drawWrappedRight(
          order.recipient_name ?? order.customers?.name ?? "—",
          yy,
          2,
          13,
          bold,
          ink,
          4.5,
        );
        yy -= 3;
      }
      if (input.settings.elements.customerPhone) {
        if (yy >= bodyBottomY) drawRight(order.phone ?? "—", yy, 13, bold, "ltr");
        yy -= 19;
      }
      if (input.settings.elements.alternatePhone && order.customers?.alternate_phone) {
        if (yy >= bodyBottomY) drawRight(order.customers.alternate_phone, yy, 10, regular, "ltr", muted);
        yy -= 14;
      }
      if (input.settings.elements.shippingCity) {
        if (yy >= bodyBottomY) {
          const city = wrapped(order.shipping_city ?? "—", w, 1, 13, bold)[0] ?? "";
          drawRight(city, yy, 13, bold);
        }
        yy -= 14;
      }
      const summaryRowY = zones.productTypeY ?? zones.subtotalY ?? zones.shippingY;
      const summaryBoundaryY = summaryRowY !== null
        ? summaryRowY + 15
        : zones.totalBoxTopY ?? zones.footerLineY;
      const drawLabeledBox = (
        label: string,
        value: string,
        topY: number,
        boxH: number,
        color = ink,
        maxLines = 2,
        labelSize = 7.5,
        textSize = 9.2,
        lineStep = 12.5,
        labelOffset = 10,
        firstLineOffset = 21,
        bottomLimitY = summaryBoundaryY,
      ) => {
        const bottomY = topY - boxH;
        if (bottomY < bottomLimitY) return topY;
        page.drawRectangle({
          x,
          y: bottomY,
          width: w,
          height: boxH,
          borderWidth: 0.5,
          borderColor: cut,
        });
        drawRight(label, topY - labelOffset, labelSize, bold, "rtl", muted, x + w - 4);
        let lineY = topY - firstLineOffset;
        const lines = wrapAndClampText(value, w - 8, maxLines, (line) => measure(line, textSize, regular));
        for (const line of lines) {
          if (lineY < bottomY + 3) break;
          drawRight(line, lineY, textSize, regular, "rtl", color, x + w - 4);
          lineY -= lineStep;
        }
        return bottomY - 12;
      };

      if (input.settings.elements.shippingAddress) {
        const addressTopY = yy + (input.settings.elements.shippingCity ? 5 : 8);
        const notesReservation = input.settings.elements.notes ? zones.notesBoxHeight + 4 : 0;
        const availableAddressHeight = Math.max(
          0,
          addressTopY - summaryBoundaryY - notesReservation,
        );
        const addressBoxHeight = Math.min(zones.addressBoxHeight, availableAddressHeight);
        const addressTextSize = 12.5;
        const addressLineStep = 13.5;
        const addressFirstLineOffset = 31;
        const addressMaxLines = Math.min(
          8,
          Math.max(
            1,
            Math.floor((addressBoxHeight - addressFirstLineOffset - 3) / addressLineStep) + 1,
          ),
        );
        yy = drawLabeledBox(
          "العنوان",
          order.shipping_address ?? "—",
          addressTopY,
          addressBoxHeight,
          ink,
          addressMaxLines,
          13,
          addressTextSize,
          addressLineStep,
          13,
          addressFirstLineOffset,
          summaryBoundaryY,
        );
      }
      if (input.settings.elements.notes) {
        yy = drawLabeledBox(
          "الملحوظات",
          order.notes?.trim() ? order.notes : "—",
          yy + 8,
          zones.notesBoxHeight,
          muted,
        );
      }

      if (zones.productTypeY !== null || zones.subtotalY !== null || zones.shippingY !== null) {
        const topRowY = zones.productTypeY ?? zones.subtotalY ?? zones.shippingY!;
        drawSectionDivider(topRowY + 15);
      }
      if (zones.productTypeY !== null) {
        const labelText = "نوع المنتج";
        const labelW = measure(labelText, 9, bold, "rtl");
        drawRight(labelText, zones.productTypeY + 1, 9, bold, "rtl", muted);
        const valueMaxW = Math.max(60, w - labelW - 10);
        const productSummary =
          wrapAndClampText(formatProductTypeSummary(order.order_items), valueMaxW, 1, (line) =>
            measure(line, 12, bold, "rtl"),
          )[0] ?? "—";
        drawLogical(productSummary, x, zones.productTypeY, 12, bold, "rtl", ink);
      }
      if (zones.subtotalY !== null) {
        drawMoneyRow("المنتجات", fmtMoney(order.subtotal, order.currency), zones.subtotalY, 9.5, regular);
      }
      if (zones.shippingY !== null) {
        drawMoneyRow("الشحن", fmtMoney(order.shipping_amount, order.currency), zones.shippingY, 9.5, regular);
      }
      if (zones.totalBoxY !== null) {
        page.drawRectangle({
          x,
          y: zones.totalBoxY,
          width: w,
          height: zones.totalBoxHeight,
          borderWidth: 1.3,
          borderColor: ink,
        });
        const label = "الإجمالي شامل الشحن";
        drawLogical(
          label,
          x + (w - measure(label, 10.5, bold, "rtl")) / 2,
          zones.totalBoxY + 27,
          10.5,
          bold,
          "rtl",
        );
        const amount = fmtAmountOnly(order.total);
        drawLogical(
          amount,
          x + (w - measure(amount, 17, bold, "ltr")) / 2,
          zones.totalBoxY + 6.5,
          17,
          bold,
          "ltr",
        );
      }

      if (hasFooter) {
        page.drawLine({
          start: { x, y: zones.footerLineY },
          end: { x: x + w, y: zones.footerLineY },
          thickness: 0.5,
          color: cut,
        });
        const footerY = y + 5.5;
        const footerSize = 6.5;
        const slotCount = Number(hasSupport) + Number(hasCreated) + Number(hasPrinted);
        const partW = (w - (slotCount - 1) * 4) / slotCount;
        if (hasSupport) {
          const supportText =
            wrapAndClampText(`دعم: ${input.settings.support_phone}`, partW, 1, (line) =>
              measure(line, footerSize, regular, "rtl"),
            )[0] ?? "";
          drawRight(supportText, footerY, footerSize, regular, "rtl", muted);
        }
        if (hasCreated) {
          const createdText =
            wrapAndClampText(`إنشاء: ${fmtCompactDate(order.created_at)}`, partW, 1, (line) =>
              measure(line, footerSize, regular, "rtl"),
            )[0] ?? "";
          const createdX = hasSupport && hasPrinted
            ? x + (w - measure(createdText, footerSize, regular, "rtl")) / 2
            : hasSupport
              ? x
              : x + w - measure(createdText, footerSize, regular, "rtl");
          drawLogical(createdText, createdX, footerY, footerSize, regular, "rtl", muted);
        }
        if (hasPrinted) {
          const printedText =
            wrapAndClampText(`طباعة: ${fmtCompactDate(input.printedAt)}`, partW, 1, (line) =>
              measure(line, footerSize, regular, "rtl"),
            )[0] ?? "";
          drawLogical(printedText, x, footerY, footerSize, regular, "rtl", muted);
        }
      }
    }
  }
  return doc.save();
}
