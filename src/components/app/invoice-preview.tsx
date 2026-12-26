import { useState } from "react";
import {
  A4,
  PAPER_MARGIN_MM,
  SLOT_GAP_MM,
  SLOT_HEIGHT_MM,
  SLOT_WIDTH_MM,
} from "@/core/invoices/layout";
import type { InvoiceSettings } from "@/core/invoices/settings";

const sampleCompactDate = "26/12/26 07:30 م";
const sampleProductType = "قميص قطني أزرق × 2";

function InvoicePaper({
  settings,
  miniature = false,
}: {
  settings: InvoiceSettings;
  miniature?: boolean;
}) {
  const size = miniature ? "text-[3px]" : "text-xs";
  const line = miniature ? "h-1" : "h-3";
  const addressBoxHeight = miniature ? "h-[28px] min-h-[28px]" : "h-[88px] min-h-[88px]";
  const notesBoxHeight = miniature ? "h-[12px] min-h-[12px]" : "h-[34px] min-h-[34px]";
  const footerSize = miniature ? "text-[2px]" : "text-[7px]";
  return (
    <div
      className={`relative flex aspect-[101/144.5] min-w-0 flex-col overflow-hidden border border-border bg-white p-[4%] text-foreground ${size}`}
      dir="rtl"
    >
      <div className="flex min-h-0 items-center justify-between gap-1 border-b border-border pb-1">
        <div className="flex min-w-0 items-center gap-1">
          {settings.elements.logo && settings.logoSignedUrl && (
            <img
              src={settings.logoSignedUrl}
              alt="شعار الشركة"
              className={`${miniature ? "size-3" : "size-8"} shrink-0 object-contain`}
            />
          )}
          {settings.elements.companyName && (
            <strong className="min-w-0 truncate">{settings.company_name}</strong>
          )}
        </div>
        {settings.elements.orderNumber && (
          <div
            className="shrink-0 truncate border-b border-foreground bg-muted p-1 text-center font-bold"
            dir="ltr"
          >
            #ORD-102
          </div>
        )}
      </div>
      {settings.elements.status && <span className="truncate">الحالة: مؤكد</span>}
      {settings.elements.customerName && (
        <strong className={`mt-0.5 line-clamp-2 ${miniature ? line : "text-[13px] leading-snug"}`}>
          أحمد محمد عبد الله
        </strong>
      )}
      {settings.elements.customerPhone && (
        <span className={`truncate font-bold ${miniature ? "" : "text-[13px]"}`} dir="ltr">
          +201012345678
        </span>
      )}
      {settings.elements.alternatePhone && (
        <span
          className={`truncate text-muted-foreground ${miniature ? "" : "text-[10px]"}`}
          dir="ltr"
        >
          +201155566677
        </span>
      )}
      {settings.elements.shippingCity && (
        <span className={`truncate font-bold ${miniature ? "" : "text-[13px]"}`}>القاهرة</span>
      )}
      {settings.elements.shippingAddress && (
        <div
          className={`mt-1 flex shrink-0 flex-col overflow-hidden border border-border p-1 ${addressBoxHeight}`}
        >
          <span
            className={`font-bold text-muted-foreground ${miniature ? footerSize : "text-[11px]"}`}
          >
            العنوان
          </span>
          <span
            className={`break-words ${miniature ? "line-clamp-3 leading-tight" : "mt-0.5 line-clamp-4 text-[11px] leading-snug"}`}
          >
            شارع التحرير، عمارة 12، الدور الثالث، شقة 7، بجوار محطة المترو
          </span>
        </div>
      )}
      {settings.elements.notes && (
        <div
          className={`mt-1 flex shrink-0 flex-col overflow-hidden border border-border p-1 ${notesBoxHeight}`}
        >
          <span className={`font-bold text-muted-foreground ${footerSize}`}>الملحوظات</span>
          <span className={`truncate text-muted-foreground ${miniature ? "" : "text-[9px]"}`}>
            يرجى الاتصال قبل التسليم.
          </span>
        </div>
      )}
      <div className="mt-auto overflow-hidden">
        {settings.elements.items && (
          <div className="flex items-center justify-between gap-1 truncate font-bold">
            <span
              className={`shrink-0 text-muted-foreground ${miniature ? footerSize : "text-[9px]"}`}
            >
              نوع المنتج
            </span>
            <span className={`truncate ${miniature ? "" : "text-[11px]"}`}>
              {sampleProductType}
            </span>
          </div>
        )}
        {settings.elements.subtotal && (
          <div className="flex justify-between truncate">
            <span>المنتجات</span>
            <span dir="ltr">400 EGP</span>
          </div>
        )}
        {settings.elements.shippingAmount && (
          <div className="flex justify-between truncate">
            <span>الشحن</span>
            <span dir="ltr">50 EGP</span>
          </div>
        )}
        {settings.elements.total && (
          <div className="mt-1 truncate border-[1.5px] border-foreground p-1 text-center font-bold">
            <span className="block">الإجمالي شامل الشحن</span>
            <span dir="ltr">450</span>
          </div>
        )}
      </div>
      {(settings.elements.supportPhone && settings.support_phone ||
        settings.elements.createdAt ||
        settings.elements.printedAt) && (
        <div className={`flex items-center justify-between gap-1 border-t border-border pt-1 text-muted-foreground ${footerSize}`}>
          {settings.elements.supportPhone && settings.support_phone && (
            <span className="whitespace-nowrap">دعم: {settings.support_phone}</span>
          )}
          {settings.elements.createdAt && (
            <span className="whitespace-nowrap">إنشاء: {sampleCompactDate}</span>
          )}
          {settings.elements.printedAt && (
            <span className="whitespace-nowrap">طباعة: {sampleCompactDate}</span>
          )}
        </div>
      )}
    </div>
  );
}

export function InvoicePreview({ settings }: { settings: InvoiceSettings }) {
  const [sheet, setSheet] = useState(false);
  return (
    <div className="space-y-2">
      <div className="flex justify-end gap-1" role="group" aria-label="نمط معاينة الفاتورة">
        <button
          type="button"
          onClick={() => setSheet(false)}
          className={`rounded-md border px-2 py-1 text-xs ${!sheet ? "border-foreground bg-muted font-semibold" : "border-border"}`}
        >
          بوليصة واحدة
        </button>
        <button
          type="button"
          onClick={() => setSheet(true)}
          className={`rounded-md border px-2 py-1 text-xs ${sheet ? "border-foreground bg-muted font-semibold" : "border-border"}`}
        >
          ورقة A4 (4 بوالص)
        </button>
      </div>
      {sheet ? (
        <div className="relative mx-auto grid aspect-[210/297] w-full max-w-[420px] grid-cols-2 grid-rows-2 gap-[1%] overflow-hidden border border-border bg-white p-[1.4%]">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="min-h-0 min-w-0">
              <InvoicePaper settings={settings} miniature />
            </div>
          ))}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-[1%] left-1/2 -translate-x-1/2 border-l border-dashed border-muted-foreground/60"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-[1.4%] top-1/2 -translate-y-1/2 border-t border-dashed border-muted-foreground/60"
          />
        </div>
      ) : (
        <div className="mx-auto w-full max-w-[280px]">
          <InvoicePaper settings={settings} />
        </div>
      )}
      <span className="sr-only">
        أبعاد ورقة A4: {A4.widthMm} × {A4.heightMm} مم، مقاس البوليصة {SLOT_WIDTH_MM} ×{" "}
        {SLOT_HEIGHT_MM} مم، الهامش {PAPER_MARGIN_MM} مم والفاصل {SLOT_GAP_MM} مم.
      </span>
    </div>
  );
}
