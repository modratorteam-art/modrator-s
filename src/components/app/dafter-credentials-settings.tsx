import { useQuery } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { getDafterCredentialsStatus } from "@/lib/dafter-secret.functions";

export function DafterCredentialsSettings() {
  const status = useQuery({ queryKey: ["platform-integrations", "dafter-credentials"],
    queryFn: () => getDafterCredentialsStatus(), retry: false });
  if (status.isError) return null;
  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <Link2 className="size-5 text-primary" />
        <h2 className="font-bold">تجهيز اتصال دافر</h2>
      </div>
      <p className="text-sm text-muted-foreground">
        {status.isPending ? "جارٍ التحقق…" : status.data?.configured
          ? "بيانات الاتصال محفوظة؛ موافقة صاحب الحساب مطلوبة عند الربط."
          : "بيانات الاتصال غير مجهزة بعد. يلزم تجهيز الربط بين التطبيقين قبل الاتصال."}
      </p>
    </section>
  );
}
