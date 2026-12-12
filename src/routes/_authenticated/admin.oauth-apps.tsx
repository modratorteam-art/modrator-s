import { DafterWebhookSettings } from "@/components/app/dafter-webhook-settings";
import { DafterCredentialsSettings } from "@/components/app/dafter-credentials-settings";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Copy, KeyRound, Plus, Save } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  listOAuthClients,
  createOAuthClient,
  rotateOAuthClientSecret,
  setOAuthClientActive,
  updateOAuthClientRedirectUris,
} from "@/lib/oauth-admin.functions";

export const Route = createFileRoute("/_authenticated/admin/oauth-apps")({
  head: () => ({ meta: [{ title: "تطبيقات OAuth — إدارة Modrator" }] }),
  component: OAuthAppsAdmin,
});

const queryKey = ["admin", "oauth-clients"] as const;

function OAuthAppsAdmin() {
  const queryClient = useQueryClient();
  const clients = useQuery({ queryKey, queryFn: () => listOAuthClients(), retry: false });
  const [name, setName] = useState("");
  const [redirectUris, setRedirectUris] = useState("");
  const [secretOnce, setSecretOnce] = useState<{ clientId: string; clientSecret: string } | null>(
    null,
  );
  const [edits, setEdits] = useState<Record<string, string>>({});
  const create = useMutation({
    gcTime: 0,
    mutationFn: () =>
      createOAuthClient({
        data: {
          name: name.trim(),
          redirectUris: redirectUris
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean),
        },
      }),
    onSuccess: async (result) => {
      setName("");
      setRedirectUris("");
      setSecretOnce({ clientId: result.client.client_id, clientSecret: result.clientSecret });
      await queryClient.invalidateQueries({ queryKey });
      toast.success("تم إنشاء تطبيق OAuth؛ انسخ الـsecret الآن لأنه لن يظهر مرة أخرى.");
    },
    onError: (error) => toast.error(error.message),
  });
  const toggle = useMutation({
    mutationFn: (input: { clientId: string; active: boolean }) =>
      setOAuthClientActive({ data: input }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      toast.success("تم تحديث حالة التطبيق وإبطال رموزه عند الإيقاف");
    },
    onError: (error) => toast.error(error.message),
  });
  const saveRedirects = useMutation({
    mutationFn: (input: { clientId: string; redirectUris: string[] }) =>
      updateOAuthClientRedirectUris({ data: input }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey });
      toast.success("تم حفظ عناوين العودة");
    },
    onError: (error) => toast.error(error.message),
  });
  const rotate = useMutation({
    gcTime: 0,
    mutationFn: (clientId: string) => rotateOAuthClientSecret({ data: { clientId } }),
    onSuccess: async (result, clientId) => {
      setSecretOnce({ clientId, clientSecret: result.clientSecret });
      await queryClient.invalidateQueries({ queryKey });
      toast.success("تم تدوير السر وإبطال التفويضات الحالية؛ سلّم السر الجديد للتطبيق.");
    },
    onError: (error) => toast.error(error.message),
  });

  const dismissSecret = () => {
    setSecretOnce(null);
    create.reset();
    rotate.reset();
  };

  return (
    <div dir="rtl" className="space-y-5">
      <div>
        <h1 className="text-xl font-extrabold">تطبيقات OAuth</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          إدارة التطبيقات التي يمكنها طلب تفويض ملف شخصي من مستخدمي Modrator. النطاق المتاح حالياً
          user:profile فقط.
        </p>
      </div>
      <DafterCredentialsSettings />
      <DafterWebhookSettings />
      {secretOnce && (
        <section
          role="alert"
          className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4"
        >
          <p className="font-semibold text-amber-900">
            السر يظهر لمرة واحدة — انسخه وسلّمه عبر قناة آمنة، ولا تضعه في المتصفح أو المستودع.
          </p>
          <div className="space-y-2">
            <label className="block text-xs font-medium">Client ID</label>
            <div className="flex gap-2">
              <Input readOnly dir="ltr" value={secretOnce.clientId} />
              <Button
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(secretOnce.clientId)}
                aria-label="نسخ Client ID"
              >
                <Copy className="size-4" />
              </Button>
            </div>
            <label className="block text-xs font-medium">Client Secret</label>
            <div className="flex gap-2">
              <Input readOnly dir="ltr" type="password" value={secretOnce.clientSecret} />
              <Button
                variant="outline"
                onClick={() => void navigator.clipboard.writeText(secretOnce.clientSecret)}
                aria-label="نسخ Client Secret"
              >
                <Copy className="size-4" />
              </Button>
              <Button variant="outline" onClick={dismissSecret}>
                إخفاء
              </Button>
            </div>
          </div>
        </section>
      )}
      <form
        className="space-y-3 rounded-xl border bg-card p-4"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <h2 className="font-bold">إنشاء عميل OAuth جديد</h2>
        <Input
          required
          minLength={2}
          maxLength={100}
          placeholder="اسم التطبيق، مثال: Dafter"
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <label className="block text-sm font-medium" htmlFor="oauth-redirects">
          Redirect URIs (عنوان واحد في كل سطر)
        </label>
        <textarea
          id="oauth-redirects"
          required
          rows={3}
          dir="ltr"
          className="w-full rounded-md border bg-background p-3 text-sm"
          placeholder="https://makhzan-shahn-asaasy.vercel.app/oauth/callback"
          value={redirectUris}
          onChange={(event) => setRedirectUris(event.target.value)}
        />
        <p className="text-xs text-muted-foreground">
          تُقبل HTTPS فقط، باستثناء HTTP على localhost للتطوير. يجب أن يطابق العنوان المرسل حرفياً أحد
          العناوين المسجلة.
        </p>
        <p className="text-xs text-muted-foreground">
          لربط Dafter بـModrator، استخدم عنوان callback المسجل لدى Dafter كما هو، دون تغيير.
        </p>
        <Button type="submit" disabled={create.isPending}>
          <Plus className="ms-2 size-4" />
          إنشاء التطبيق
        </Button>
      </form>
      <section className="space-y-3">
        <h2 className="font-bold">التطبيقات المسجلة</h2>
        {clients.isLoading ? (
          <p className="text-sm text-muted-foreground">جارٍ التحميل…</p>
        ) : clients.error ? (
          <p role="alert" className="text-sm text-destructive">
            تعذر تحميل التطبيقات.
          </p>
        ) : clients.data?.length ? (
          clients.data.map((client) => (
            <article key={client.client_id} className="space-y-3 rounded-xl border bg-card p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold">{client.name}</h3>
                  <p className="mt-1 break-all font-mono text-xs text-muted-foreground" dir="ltr">
                    {client.client_id}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    النطاقات: {client.allowed_scopes.join(", ")} · آخر 4 من السر:{" "}
                    <span dir="ltr">{client.client_secret_last4}</span>
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant={client.is_active ? "outline" : "default"}
                    disabled={toggle.isPending}
                    onClick={() =>
                      toggle.mutate({ clientId: client.client_id, active: !client.is_active })
                    }
                  >
                    {client.is_active ? "إيقاف التطبيق" : "تفعيل التطبيق"}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={rotate.isPending}
                    onClick={() => {
                      if (window.confirm("تدوير السر يبطل كل التفويضات الحالية. هل تريد المتابعة؟"))
                        rotate.mutate(client.client_id);
                    }}
                  >
                    <KeyRound className="ms-1 size-4" />
                    تدوير السر
                  </Button>
                </div>
              </div>
              <div className="space-y-2">
                <label className="block text-xs font-medium">عناوين العودة المصرح بها</label>
                <textarea
                  rows={Math.min(5, Math.max(2, client.redirect_uris.length))}
                  dir="ltr"
                  className="w-full rounded-md border bg-background p-3 text-sm"
                  value={edits[client.client_id] ?? client.redirect_uris.join("\n")}
                  onChange={(event) =>
                    setEdits((current) => ({ ...current, [client.client_id]: event.target.value }))
                  }
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={saveRedirects.isPending}
                  onClick={() =>
                    saveRedirects.mutate({
                      clientId: client.client_id,
                      redirectUris: (edits[client.client_id] ?? client.redirect_uris.join("\n"))
                        .split("\n")
                        .map((s: string) => s.trim())
                        .filter(Boolean),
                    })
                  }
                >
                  <Save className="ms-1 size-4" />
                  حفظ العناوين
                </Button>
              </div>
            </article>
          ))
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            لا توجد تطبيقات مسجلة.
          </p>
        )}
      </section>
    </div>
  );
}
