import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Clipboard, Eye, KeyRound, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getDafterSecretStatus,
  revealDafterSecret,
  rotateDafterSecret,
  saveDafterSecret,
} from "@/lib/dafter-secret.functions";

const secretQueryKey = ["platform-integrations", "dafter-secret"] as const;
const webhookUrl = "https://modrator.vercel.app/api/public/integrations/dafter/webhook";

export function DafterWebhookSettings() {
  const queryClient = useQueryClient();
  const [manualSecret, setManualSecret] = useState("");
  const [revealedSecret, setRevealedSecret] = useState<string | null>(null);
  const status = useQuery({
    queryKey: secretQueryKey,
    queryFn: () => getDafterSecretStatus(),
    retry: false,
  });
  const reveal = useMutation({
    mutationFn: () => revealDafterSecret(),
    onSuccess: async ({ secret }) => {
      setRevealedSecret(secret);
      await queryClient.invalidateQueries({ queryKey: secretQueryKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const rotate = useMutation({
    mutationFn: () => rotateDafterSecret(),
    onSuccess: async ({ secret }) => {
      setRevealedSecret(secret);
      toast.warning("تغير السر. حدّث القيمة المقابلة لدى Dafter قبل استئناف التواقيع.");
      await queryClient.invalidateQueries({ queryKey: secretQueryKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const save = useMutation({
    mutationFn: (secret: string) => saveDafterSecret({ data: { secret } }),
    onSuccess: async () => {
      setManualSecret("");
      setRevealedSecret(null);
      toast.success("تم حفظ السر المشترك مشفراً. حدّث القيمة المقابلة لدى Dafter عند الحاجة.");
      await queryClient.invalidateQueries({ queryKey: secretQueryKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`تم نسخ ${label}`);
    } catch {
      toast.error("تعذر النسخ من هذا المتصفح");
    }
  };

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <KeyRound className="size-5 text-primary" />
        <h2 className="font-bold">Webhook المشترك مع Dafter</h2>
      </div>
      <p className="mb-2 text-sm text-muted-foreground">
        رابط استقبال تحديثات Dafter؛ السر لا يظهر إلا لمدير المنصة بعد طلب صريح.
      </p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input readOnly value={webhookUrl} dir="ltr" className="font-mono text-xs" />
        <Button type="button" variant="outline" onClick={() => void copy(webhookUrl, "الرابط")}>
          <Clipboard className="ms-2 size-4" /> نسخ الرابط
        </Button>
      </div>
      {status.data && (
        <div className="mt-4 space-y-3 rounded-lg border p-3">
          <p className="text-sm">
            حالة السر: <strong>{status.data.configured ? "مُعد" : "غير مُعد"}</strong>
            {status.data.last4 ? ` · ينتهي بـ ${status.data.last4}` : ""}
            {status.data.source === "environment"
              ? " · مصدره متغير البيئة الاحتياطي"
              : status.data.source === "vault"
                ? " · محفوظ في الخزنة"
                : ""}
          </p>
          {revealedSecret && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input readOnly value={revealedSecret} dir="ltr" className="font-mono text-xs" />
              <Button
                type="button"
                variant="outline"
                onClick={() => void copy(revealedSecret, "السر")}
              >
                <Clipboard className="ms-2 size-4" /> نسخ السر
              </Button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={reveal.isPending}
              onClick={() => reveal.mutate()}
            >
              <Eye className="ms-2 size-4" />{" "}
              {status.data.configured ? "عرض السر" : "توليد وعرض السر"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={rotate.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    "سيُستبدل السر فوراً وقد تتوقف التواقيع حتى تحديث Dafter. هل تريد المتابعة؟",
                  )
                )
                  rotate.mutate();
              }}
            >
              <RefreshCw className="ms-2 size-4" /> إعادة توليد
            </Button>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              type="password"
              autoComplete="new-password"
              value={manualSecret}
              onChange={(event) => setManualSecret(event.target.value)}
              placeholder="أدخل سرّاً من 64 خانة Hex"
              dir="ltr"
              maxLength={64}
              className="font-mono text-xs"
            />
            <Button
              type="button"
              variant="outline"
              disabled={!/^[0-9a-fA-F]{64}$/.test(manualSecret) || save.isPending}
              onClick={() => {
                if (
                  window.confirm(
                    "سيُستبدل السر الحالي. تأكد من تحديث السر المقابل لدى Dafter. متابعة؟",
                  )
                )
                  save.mutate(manualSecret);
              }}
            >
              حفظ السر يدوياً
            </Button>
          </div>
        </div>
      )}
      {status.isError && (
        <p className="mt-3 text-xs text-muted-foreground">إدارة السر متاحة لمدير المنصة فقط.</p>
      )}
    </section>
  );
}
