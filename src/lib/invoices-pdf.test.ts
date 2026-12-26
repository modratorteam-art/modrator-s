import { readFile } from "node:fs/promises";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { splitVisualBidiRuns, wrapAndClampText } from "@/core/invoices/arabic-text";
import { mmToPt } from "@/core/invoices/layout";
import { resolveInvoiceSettings } from "@/core/invoices/settings";
import { loadInvoiceFonts } from "./invoice-fonts.server";
import { buildInvoicesPdf } from "./invoices-pdf.server";

const order = (id: string) => ({
  id,
  reference: `ORD-${id}`,
  created_at: new Date().toISOString(),
  recipient_name: "أحمد محمد عبد الله صاحب عنوان طويل جدًا",
  phone: "+2010",
  shipping_city: "القاهرة",
  shipping_address: "عنوان طويل للغاية لاختبار الالتفاف ومنع التداخل داخل البوليصة",
  subtotal: 100,
  shipping_amount: 20,
  total: 120,
  currency: "EGP",
  notes: "ملاحظات طويلة للاختبار يجب ألا تتجاوز المنطقة المحجوزة أو تتداخل مع صندوق الإجمالي.",
  customers: { name: "أحمد", alternate_phone: "+2011" },
  order_items: [1, 2, 3, 4, 5].map((item) => ({ item_name: `منتج ${item}`, quantity: 1 })),
  status: "confirmed",
});

describe("invoice PDF", () => {
  it("creates valid one-page and two-page PDFs with real local fonts", async () => {
    const settings = resolveInvoiceSettings(undefined, "متجر");
    const fonts = {
      regular: new Uint8Array(await readFile("public/fonts/Cairo-Regular.ttf")),
      bold: new Uint8Array(await readFile("public/fonts/Cairo-Bold.ttf")),
    };
    expect(Buffer.from(fonts.regular).equals(Buffer.from(fonts.bold))).toBe(false);
    const one = await buildInvoicesPdf({
      orders: [order("1")],
      settings: { ...settings, elements: { ...settings.elements, status: true } },
      printedAt: new Date().toISOString(),
      fonts,
    });
    const five = await buildInvoicesPdf({
      orders: [1, 2, 3, 4, 5].map(String).map(order),
      settings,
      printedAt: new Date().toISOString(),
      fonts,
    });
    expect(new TextDecoder().decode(one.slice(0, 5))).toBe("%PDF-");
    expect((await PDFDocument.load(one)).getPageCount()).toBe(1);
    expect((await PDFDocument.load(five)).getPageCount()).toBe(2);
  });

  it("keeps long Arabic content and a real logo within one PDF page", async () => {
    const settings = resolveInvoiceSettings(undefined, "متجر");
    const fonts = loadInvoiceFonts();
    expect(fonts.regular.byteLength).toBe(
      (await readFile("public/fonts/Cairo-Regular.ttf")).byteLength,
    );
    expect(fonts.bold.byteLength).toBe((await readFile("public/fonts/Cairo-Bold.ttf")).byteLength);
    expect(fonts.regular.byteLength).toBeGreaterThan(0);
    expect(fonts.bold.byteLength).toBeGreaterThan(0);
    expect(Buffer.from(fonts.regular).equals(Buffer.from(fonts.bold))).toBe(false);
    const logoBytes = new Uint8Array(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
        "base64",
      ),
    );
    const longOrder = {
      ...order("long"),
      recipient_name: "أحمد محمد عبد الله صاحب عنوان طويل جدًا لاختبار عدم تجاوز حدود البوليصة",
      shipping_city: "مدينة طويلة الاسم لاختبار القص داخل السطر الواحد",
      shipping_address:
        "عنوان شحن طويل للغاية يحتوي على تفاصيل كثيرة لاختبار الالتفاف ومنع التداخل مع المنتجات والملخص المالي",
      notes: "ملاحظات طويلة جدًا لاختبار الالتفاف داخل المساحة المتاحة ومنع تجاوز الحدود أو التداخل مع صندوق الإجمالي",
      order_items: Array.from({ length: 6 }, (_, index) => ({
        item_name: `منتج عربي طويل جدًا للاختبار ومنع تجاوز إطار البوليصة رقم ${index + 1}`,
        quantity: 1,
      })),
    };
    const pdf = await buildInvoicesPdf({
      orders: [longOrder],
      settings: {
        ...settings,
        elements: {
          ...settings.elements,
          createdAt: false,
          printedAt: false,
          logo: true,
          subtotal: true,
          shippingAmount: true,
          total: true,
          supportPhone: true,
          status: true,
        },
        support_phone: "+201000000000",
      },
      logoBytes,
      printedAt: new Date().toISOString(),
      fonts,
    });
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it("creates one-page PDFs for empty notes, one item, and multiple items with all elements enabled", async () => {
    const settings = resolveInvoiceSettings(undefined, "متجر");
    const fonts = loadInvoiceFonts();
    const allElements = {
      ...settings.elements,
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
      shippingAddress: true,
      notes: true,
    };
    const oneItem = {
      ...order("single"),
      notes: null,
      order_items: [{ item_name: "قميص قطني أزرق", quantity: 2 }],
    };
    const manyItems = {
      ...order("multiple"),
      notes: null,
      order_items: [
        { item_name: "قميص قطني أزرق", quantity: 2 },
        { item_name: "بنطال عملي أسود", quantity: 1 },
        { item_name: "حزام جلدي", quantity: 1 },
      ],
    };
    const pdf = await buildInvoicesPdf({
      orders: [oneItem, manyItems],
      settings: {
        ...settings,
        elements: allElements,
        support_phone: "+201000000000",
      },
      printedAt: new Date().toISOString(),
      fonts,
    });
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });

  it("fits seven complete lines of a long Arabic address with roomier line spacing", async () => {
    const fonts = loadInvoiceFonts();
    const measurementDoc = await PDFDocument.create();
    measurementDoc.registerFontkit(fontkit);
    const addressFont = await measurementDoc.embedFont(fonts.regular, { subset: false });
    const maxWidth = 93 * mmToPt - 8;
    const measure = (text: string) =>
      splitVisualBidiRuns(text).reduce(
        (width, run) => width + addressFont.widthOfTextAtSize(run.text, 12.5),
        0,
      );
    const words = [
      "شارع",
      "التحرير",
      "عمارة",
      "رقم",
      "اثني",
      "عشر",
      "الطابق",
      "الثالث",
      "بجوار",
      "المتجر",
      "الرئيسي",
      "وسط",
      "المدينة",
      "القاهرة",
      "الجمهورية",
    ];
    const addressWords: string[] = [];
    let line = "";
    let wordIndex = 0;
    let generatedLines = 1;
    while (generatedLines <= 7) {
      const word = words[wordIndex % words.length]!;
      const candidate = line ? `${line} ${word}` : word;
      if (measure(candidate) <= maxWidth) {
        addressWords.push(word);
        line = candidate;
        wordIndex += 1;
      } else if (generatedLines < 7) {
        generatedLines += 1;
        line = "";
      } else {
        break;
      }
    }
    const address = addressWords.join(" ");
    const lines = wrapAndClampText(address, maxWidth, 7, measure);
    expect(lines).toHaveLength(7);
    expect(lines.join(" ")).toBe(address);

    const boxTop = 120;
    const boxHeight = 120;
    const lastLineBaseline = boxTop - 31 - (lines.length - 1) * 13.5;
    expect(lastLineBaseline).toBeGreaterThanOrEqual(boxTop - boxHeight + 3);

    const settings = resolveInvoiceSettings(undefined, "متجر");
    const pdf = await buildInvoicesPdf({
      orders: [
        {
          ...order("eight-lines"),
          recipient_name: "أحمد",
          customers: { name: "أحمد", alternate_phone: null },
          shipping_address: address,
        },
      ],
      settings,
      printedAt: new Date().toISOString(),
      fonts,
    });
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
    expect((await PDFDocument.load(pdf)).getPageCount()).toBe(1);
  });
});
