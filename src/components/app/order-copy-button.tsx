import { useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { orderCopyFields } from "@/lib/operations";
import { orderToText, type CopyOrder } from "@/lib/orders-copy";
import { useScope } from "@/lib/scope";

export function OrderCopyButton({ order }: { order: CopyOrder }) {
  const scope = useScope();
  const [copying, setCopying] = useState(false);
  const copy = async () => {
    if (copying) return;
    setCopying(true);
    try {
      if (!navigator.clipboard?.writeText) throw new Error("النسخ غير متاح في هذا المتصفح");
      const content = orderCopyFields(scope, order.id).then((fields) => orderToText(order, fields));
      // Preserve the click's user activation on mobile Safari while custom fields load.
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          "text/plain": content.then((text) => new Blob([text], { type: "text/plain" })),
        })]);
      } else {
        await navigator.clipboard.writeText(await content);
      }
      toast.success("تم نسخ بيانات الطلب");
    } catch (error) {
      toast.error(error instanceof Error ? `تعذر نسخ الطلب: ${error.message}` : "تعذر نسخ الطلب، حاول مرة أخرى");
    } finally {
      setCopying(false);
    }
  };
  return (
    <Button type="button" size="sm" variant="outline" disabled={copying}
      className="gap-1.5" aria-label={`نسخ الطلب ${order.reference ?? ""}`.trim()}
      onClick={() => void copy()}>
      {copying ? <Loader2 className="size-4 animate-spin" /> : <Copy className="size-4" />}
      نسخ
    </Button>
  );
}