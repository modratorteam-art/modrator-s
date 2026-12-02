import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import {
  AlertTriangle,
  Blocks,
  CheckCircle2,
  CircleOff,
  Clipboard,
  Link2,
  LoaderCircle,
  Unlink,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ApprovedAppId, IntegrationSummary } from "@/lib/oauth/apps";
import {
  disconnectIntegrationFn,
  listIntegrationsFn,
  startIntegrationConnectFn,
} from "@/lib/oauth/integrations.functions";

export const oauthIntegrationsQueryOptions = queryOptions({
  queryKey: ["oauth-integrations"],
  queryFn: () => listIntegrationsFn(),
});

type OAuthClientPanelProps = {
  callbackUrl?: string | null;
  title?: string;
  subtitle?: string;
};

function formatConnectionDate(value: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("ar-EG", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function StatusBadge({ status }: { status: IntegrationSummary["status"] }) {
  if (status === "connected") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
        <CheckCircle2 className="h-3.5 w-3.5" />
        متصل
      </span>
    );
  }
  if (status === "needs_reauth") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-destructive/10 px-3 py-1 text-xs font-semibold text-destructive">
        <AlertTriangle className="h-3.5 w-3.5" />
        يلزم إعادة الربط
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
      <CircleOff className="h-3.5 w-3.5" />
      غير متصل
    </span>
  );
}

export function OAuthClientPanel({
  callbackUrl,
  title = "عميل OAuth — الاتصال بمزوّد خارجي",
  subtitle = "يستخدم هذا المسار إعدادات الخادم والتطبيقات المعتمدة فقط؛ لا تُعرض أسرار العميل أو الرموز للمتصفح.",
}: OAuthClientPanelProps) {
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(oauthIntegrationsQueryOptions);
  const startConnect = useServerFn(startIntegrationConnectFn);
  const disconnectApp = useServerFn(disconnectIntegrationFn);
  const [busyApp, setBusyApp] = useState<ApprovedAppId | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<IntegrationSummary | null>(null);

  async function copyCallback() {
    if (!callbackUrl) return;
    try {
      await navigator.clipboard.writeText(callbackUrl);
      toast.success("تم نسخ رابط OAuth Client Callback.");
    } catch {
      toast.error("تعذر النسخ تلقائيًا. حدّد الرابط وانسخه يدويًا.");
    }
  }

  async function handleConnect(app: IntegrationSummary) {
    if (!app.canConnect) return;
    setBusyApp(app.appId);
    try {
      const result = await startConnect({ data: { appId: app.appId } });
      if (!result.ok) {
        toast.error(result.message);
        setBusyApp(null);
        return;
      }
      window.location.assign(result.authorizeUrl);
    } catch {
      toast.error(`تعذر بدء عملية الربط مع ${app.name}. يرجى المحاولة مرة أخرى.`);
      setBusyApp(null);
    }
  }

  async function confirmDisconnect() {
    if (!disconnectTarget) return;
    const target = disconnectTarget;
    setBusyApp(target.appId);
    try {
      const result = await disconnectApp({ data: { appId: target.appId } });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["oauth-integrations"] });
      toast.success(`تم فصل ${target.name} بنجاح.`);
      setDisconnectTarget(null);
    } catch {
      toast.error(`تعذر فصل ${target.name}. يرجى المحاولة مرة أخرى.`);
    } finally {
      setBusyApp(null);
    }
  }

  return (
    <details className="rounded-xl border border-border bg-card p-4 sm:p-5" dir="rtl">
      <summary className="flex cursor-pointer list-none flex-col gap-1 sm:flex-row sm:items-center sm:justify-between [&::-webkit-details-marker]:hidden">
        <span className="text-lg font-semibold text-foreground">{title}</span>
        <span className="text-xs text-muted-foreground">اضغط لعرض إعدادات الاتصال</span>
      </summary>
      <div className="space-y-3 pt-4">
        <p className="text-sm text-muted-foreground">{subtitle}</p>

        {callbackUrl !== undefined && (
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-medium">
                  Redirect URI / Callback URL الخاص بـ Modrator
                </span>
                {callbackUrl && (
                  <Button type="button" variant="outline" size="sm" onClick={copyCallback}>
                    <Clipboard className="ml-2 h-4 w-4" />
                    نسخ الرابط
                  </Button>
                )}
              </div>
              {callbackUrl ? (
                <code
                  dir="ltr"
                  className="block w-full overflow-x-auto rounded-md bg-muted p-3 text-left text-sm"
                >
                  {callbackUrl}
                </code>
              ) : (
                <p className="text-sm text-muted-foreground">
                  رابط Callback غير متاح حتى يُضبط عنوان النشر العام الموثوق لهذه البيئة.
                </p>
              )}
              <p className="text-xs leading-relaxed text-muted-foreground">
                سجّل هذا الرابط لدى إعدادات Redirect URI / Authorized Redirect URIs لكل مزوّد خارجي
                على حدة. وهو المسار نفسه المستخدم لبدء التفويض والتحقق من الرجوع، ويُشتق من عنوان
                النشر الموثوق.
              </p>
            </CardContent>
          </Card>
        )}

        <p className="text-xs text-muted-foreground">
          يدعم الـ Backend التطبيقات المعتمدة الثلاثة فقط، ولا يدعم إضافة مزوّد عام أو Discovery من
          هذه الواجهة. القيم أدناه مأخوذة من إعدادات الخادم؛ لا يُعرض Client Secret أو أي رمز.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          {data.integrations.map((app) => {
            const isBusy = busyApp === app.appId;
            const connectedDate = formatConnectionDate(app.connectedAt);
            const refreshedDate = formatConnectionDate(app.lastRefreshedAt);
            return (
              <Card key={app.appId} className="border-border bg-card">
                <CardContent className="flex h-full flex-col justify-between gap-5 p-4 sm:p-5">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                          <Blocks className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="break-words text-lg font-bold text-foreground">
                            {app.name}
                          </h3>
                          {connectedDate && (
                            <p className="text-xs text-muted-foreground">
                              متصل منذ {connectedDate}
                            </p>
                          )}
                          {refreshedDate && (
                            <p className="text-xs text-muted-foreground">
                              آخر تحديث للرمز: {refreshedDate}
                            </p>
                          )}
                        </div>
                      </div>
                      <StatusBadge status={app.status} />
                    </div>
                    <p className="text-sm leading-relaxed text-muted-foreground">
                      {app.description}
                    </p>
                    <dl className="grid gap-2 rounded-md bg-muted/50 p-3 text-xs sm:grid-cols-2">
                      <div className="min-w-0">
                        <dt className="font-semibold text-foreground">عنوان الخدمة</dt>
                        <dd dir="ltr" className="break-all text-left text-muted-foreground">
                          {app.clientConfig.baseUrl ?? "غير محدد"}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="font-semibold text-foreground">Authorization URL</dt>
                        <dd dir="ltr" className="break-all text-left text-muted-foreground">
                          {app.clientConfig.authorizationUrl ?? "غير مهيأ"}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="font-semibold text-foreground">Token URL</dt>
                        <dd dir="ltr" className="break-all text-left text-muted-foreground">
                          {app.clientConfig.tokenUrl ?? "غير مهيأ"}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="font-semibold text-foreground">Revocation URL</dt>
                        <dd dir="ltr" className="break-all text-left text-muted-foreground">
                          {app.clientConfig.revocationUrl ?? "غير مهيأ"}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="font-semibold text-foreground">Client ID</dt>
                        <dd dir="ltr" className="break-all text-left text-muted-foreground">
                          {app.clientConfig.clientId || "غير مهيأ"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-foreground">Client Secret</dt>
                        <dd className="text-muted-foreground">
                          {app.clientConfig.clientSecretConfigured ? "مهيأ على الخادم" : "غير مهيأ"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-foreground">Scopes</dt>
                        <dd dir="ltr" className="break-words text-left text-muted-foreground">
                          {app.clientConfig.scopes.length
                            ? app.clientConfig.scopes.join(" ")
                            : "لا توجد"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-foreground">التدفق والحماية</dt>
                        <dd dir="ltr" className="break-words text-left text-muted-foreground">
                          {app.clientConfig.grantTypes.join(", ")} · {app.clientConfig.pkceMethod} ·{" "}
                          {app.clientConfig.tokenEndpointAuthMethod}
                        </dd>
                      </div>
                    </dl>
                    {!app.canConnect && app.status !== "connected" && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        بيانات المزوّد غير مهيأة على الخادم؛ لا يمكن بدء التفويض الآن.
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
                    {app.status === "connected" ? (
                      <Button
                        variant="outline"
                        className="h-10 w-full border-destructive/30 text-sm text-destructive hover:bg-destructive/10 hover:text-destructive"
                        disabled={isBusy}
                        onClick={() => setDisconnectTarget(app)}
                      >
                        {isBusy ? (
                          <LoaderCircle className="ml-2 h-4 w-4 animate-spin" />
                        ) : (
                          <Unlink className="ml-2 h-4 w-4" />
                        )}
                        فصل
                      </Button>
                    ) : (
                      <Button
                        className="h-10 w-full text-sm"
                        disabled={isBusy || !app.canConnect}
                        onClick={() => void handleConnect(app)}
                      >
                        {isBusy ? (
                          <LoaderCircle className="ml-2 h-4 w-4 animate-spin" />
                        ) : (
                          <Link2 className="ml-2 h-4 w-4" />
                        )}
                        {!app.canConnect
                          ? "غير مهيأ على الخادم"
                          : app.status === "needs_reauth"
                            ? "إعادة الاتصال"
                            : "بدء الاتصال"}
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>

        <Dialog
          open={disconnectTarget !== null}
          onOpenChange={(open) => {
            if (!open && busyApp === null) setDisconnectTarget(null);
          }}
        >
          <DialogContent className="max-w-[calc(100vw-2rem)] rounded-xl p-5 sm:max-w-md">
            <DialogHeader>
              <DialogTitle>فصل الاتصال مع {disconnectTarget?.name}</DialogTitle>
              <DialogDescription>
                سيتم إلغاء تصريح الاتصال وحذف الرموز المشفرة محليًا. يمكنك إعادة الربط لاحقًا.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:justify-start">
              <Button
                variant="destructive"
                disabled={busyApp !== null}
                onClick={() => void confirmDisconnect()}
              >
                {busyApp !== null && <LoaderCircle className="ml-2 h-4 w-4 animate-spin" />}
                تأكيد الفصل
              </Button>
              <Button
                variant="outline"
                disabled={busyApp !== null}
                onClick={() => setDisconnectTarget(null)}
              >
                إلغاء
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </details>
  );
}
