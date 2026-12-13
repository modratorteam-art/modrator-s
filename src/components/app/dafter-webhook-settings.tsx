import { useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { getDafterSecretStatus } from "@/lib/dafter-secret.functions";

export function DafterWebhookSettings() {
  const status = useQuery({
    queryKey: ["platform-integrations", "dafter-secret"],
    queryFn: () => getDafterSecretStatus(),
    retry: false,
  });
  if (status.isError) return null;
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck className="size-5 text-primary" />
        <h2 className="font-bold">حماية ربط دافر</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        {status.isPending ? "جارٍ التحقق…" : status.data?.configured
          ? "إعداد الحماية محفوظ. نجاح المزامنة يتطلب توافقه مع دافر."
          : "حماية الربط غير مجهزة بعد؛ الطلبات تظل محفوظة لحين تجهيزها."}
      </p>
      <p className="mt-2 text-xs text-muted-foreground">لا تحتاج لإدخال مفاتيح أو نسخ روابط من هذه الصفحة.</p>
    </section>
  );
}
