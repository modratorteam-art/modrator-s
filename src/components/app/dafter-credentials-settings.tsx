import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getDafterCredentialsStatus, saveDafterCredentials } from "@/lib/dafter-secret.functions";

const key = ["platform-integrations", "dafter-credentials"] as const;

export function DafterCredentialsSettings() {
  const queryClient = useQueryClient();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const status = useQuery({ queryKey: key, queryFn: () => getDafterCredentialsStatus(), retry: false });
  const saveFn = useServerFn(saveDafterCredentials);
  const save = useMutation({
    mutationFn: () => saveFn({ data: { clientId, clientSecret } }),
    onSuccess: async () => {
      setClientId("");
      setClientSecret("");
      toast.success("تم حفظ بيانات الاعتماد مشفرة");
      await queryClient.invalidateQueries({ queryKey: key });
      await queryClient.invalidateQueries({ queryKey: ["personal-integrations", "dafter"] });
    },
    onError: (error) => toast.error(error.message),
  });
  if (status.isError) return null;
  const valid = clientId.trim().length > 0 && clientSecret.trim().length >= 16;

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck className="size-5 text-primary" />
        <h2 className="font-bold">بيانات اعتماد Dafter</h2>
      </div>
      <p className="mb-3 text-sm text-muted-foreground">
        الصق Client ID و Client Secret اللذين أنشأتهما في Dafter. يُحفظان مشفرين ولا يظهر السر بعد الحفظ.
      </p>
      {status.data && (
        <p className="mb-3 text-sm">
          الحالة الحالية:{" "}
          <strong>
            {status.data.clientId && status.data.secretSet ? "محفوظة" : "غير محفوظة"}
          </strong>
          {status.data.clientId ? (
            <span dir="ltr" className="ms-2 font-mono text-xs">{status.data.clientId}</span>
          ) : null}
        </p>
      )}
      <div className="space-y-2">
        <Input
          aria-label="Client ID"
          placeholder="Client ID"
          dir="ltr"
          value={clientId}
          onChange={(e) => setClientId(e.target.value)}
          className="font-mono text-xs"
        />
        <Input
          aria-label="Client Secret"
          placeholder="Client Secret"
          type="password"
          autoComplete="new-password"
          dir="ltr"
          value={clientSecret}
          onChange={(e) => setClientSecret(e.target.value)}
          className="font-mono text-xs"
        />
        <Button type="button" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
          حفظ بيانات الاعتماد
        </Button>
      </div>
    </section>
  );
}
