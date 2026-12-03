import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState, type FormEvent } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { IntegrationSummary } from "@/lib/oauth/apps";
import {
  disconnectIntegrationFn,
  listIntegrationsFn,
  readOAuthProviderMetadataFn,
  saveOAuthProviderFn,
  startIntegrationConnectFn,
  testOAuthProviderFn,
} from "@/lib/oauth/integrations.functions";

export const oauthIntegrationsQueryOptions = queryOptions({
  queryKey: ["oauth-integrations"],
  queryFn: () => listIntegrationsFn(),
});

type OAuthClientPanelProps = {
  callbackUrl?: string | null;
  title?: string;
  subtitle?: string;
  /** The provider editor is administrative and must never render in the user integrations page. */
  adminMode?: boolean;
};

type ProviderFormState = {
  appId: string | null;
  name: string;
  issuerUrl: string;
  metadataUrl: string;
  authorizationUrl: string;
  tokenUrl: string;
  revocationUrl: string;
  clientId: string;
  clientSecret: string;
  clearClientSecret: boolean;
  scopes: string;
  tokenEndpointAuthMethod: "client_secret_basic" | "client_secret_post" | "none";
};

const emptyProviderForm: ProviderFormState = {
  appId: null,
  name: "",
  issuerUrl: "",
  metadataUrl: "",
  authorizationUrl: "",
  tokenUrl: "",
  revocationUrl: "",
  clientId: "",
  clientSecret: "",
  clearClientSecret: false,
  scopes: "",
  tokenEndpointAuthMethod: "client_secret_post",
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
  adminMode = false,
}: OAuthClientPanelProps) {
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(oauthIntegrationsQueryOptions);
  const startConnect = useServerFn(startIntegrationConnectFn);
  const disconnectApp = useServerFn(disconnectIntegrationFn);
  const saveProvider = useServerFn(saveOAuthProviderFn);
  const readMetadata = useServerFn(readOAuthProviderMetadataFn);
  const testProvider = useServerFn(testOAuthProviderFn);
  const [busyApp, setBusyApp] = useState<string | null>(null);
  const [disconnectTarget, setDisconnectTarget] = useState<IntegrationSummary | null>(null);
  const [disconnectDirection, setDisconnectDirection] = useState<"inbound" | "outbound">(
    "outbound",
  );
  const [providerForm, setProviderForm] = useState<ProviderFormState>(emptyProviderForm);
  const [providerBusy, setProviderBusy] = useState(false);
  // Every approved and configured application is visible, including disconnected ones.
  const visibleIntegrations = adminMode
    ? data.integrations
    : data.integrations.filter((app) => !app.appId.startsWith("custom_"));

  function updateProviderForm<K extends keyof ProviderFormState>(
    key: K,
    value: ProviderFormState[K],
  ) {
    setProviderForm((current) => ({ ...current, [key]: value }));
  }

  function editProvider(app: IntegrationSummary) {
    setProviderForm({
      appId: app.appId,
      name: app.name,
      issuerUrl: app.clientConfig.baseUrl ?? "",
      metadataUrl: app.clientConfig.metadataUrl ?? "",
      authorizationUrl: app.clientConfig.authorizationUrl ?? "",
      tokenUrl: app.clientConfig.tokenUrl ?? "",
      revocationUrl: app.clientConfig.revocationUrl ?? "",
      clientId: app.clientConfig.clientId,
      clientSecret: "",
      clearClientSecret: false,
      scopes: app.clientConfig.scopes.join(" "),
      tokenEndpointAuthMethod: app.clientConfig.tokenEndpointAuthMethod,
    });
  }

  async function saveProviderSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setProviderBusy(true);
    try {
      const result = await saveProvider({
        data: {
          ...(providerForm.appId ? { appId: providerForm.appId } : {}),
          name: providerForm.name,
          issuerUrl: providerForm.issuerUrl,
          metadataUrl: providerForm.metadataUrl,
          authorizationUrl: providerForm.authorizationUrl,
          tokenUrl: providerForm.tokenUrl,
          revocationUrl: providerForm.revocationUrl,
          clientId: providerForm.clientId,
          ...(providerForm.clientSecret ? { clientSecret: providerForm.clientSecret } : {}),
          clearClientSecret: providerForm.clearClientSecret,
          scopes: providerForm.scopes.split(/[\s,]+/).filter(Boolean),
          tokenEndpointAuthMethod: providerForm.tokenEndpointAuthMethod,
        },
      });
      await queryClient.invalidateQueries({ queryKey: ["oauth-integrations"] });
      setProviderForm(emptyProviderForm);
      toast.success("تم حفظ إعدادات مزود OAuth. السر محفوظ مشفرًا على الخادم فقط.");
      if (!result.secretConfigured && providerForm.tokenEndpointAuthMethod !== "none") {
        toast.error(
          "لم يُحفظ Client Secret؛ لن يتاح الاتصال حتى تضيف السر أو تختار مصادقة بدون سر.",
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر حفظ إعدادات مزود OAuth.");
    } finally {
      setProviderBusy(false);
    }
  }

  async function importMetadata() {
    if (!providerForm.metadataUrl.trim()) {
      toast.error("أدخل رابط Discovery / Metadata أولًا.");
      return;
    }
    setProviderBusy(true);
    try {
      const metadata = await readMetadata({
        data: { metadataUrl: providerForm.metadataUrl.trim() },
      });
      if (
        (metadata.response_types_supported &&
          !metadata.response_types_supported.includes("code")) ||
        (metadata.grant_types_supported &&
          !metadata.grant_types_supported.includes("authorization_code")) ||
        (metadata.code_challenge_methods_supported &&
          !metadata.code_challenge_methods_supported.includes("S256"))
      ) {
        throw new Error("المزوّد لا يعلن دعم Authorization Code و/أو PKCE S256 المطلوبة.");
      }
      const authMethods = metadata.token_endpoint_auth_methods_supported ?? [];
      const authMethod = authMethods.includes("client_secret_basic")
        ? "client_secret_basic"
        : authMethods.includes("client_secret_post")
          ? "client_secret_post"
          : authMethods.includes("none")
            ? "none"
            : providerForm.tokenEndpointAuthMethod;
      setProviderForm((current) => ({
        ...current,
        issuerUrl: metadata.issuer ?? current.issuerUrl,
        authorizationUrl: metadata.authorization_endpoint ?? current.authorizationUrl,
        tokenUrl: metadata.token_endpoint ?? current.tokenUrl,
        revocationUrl: metadata.revocation_endpoint ?? current.revocationUrl,
        tokenEndpointAuthMethod: authMethod,
        scopes: current.scopes || metadata.scopes_supported?.join(" ") || current.scopes,
      }));
      toast.success("تمت قراءة Metadata؛ راجع القيم المستوردة ثم احفظها.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر قراءة Metadata.");
    } finally {
      setProviderBusy(false);
    }
  }

  async function testProviderEndpoints() {
    setProviderBusy(true);
    try {
      const result = await testProvider({
        data: {
          authorizationUrl: providerForm.authorizationUrl,
          tokenUrl: providerForm.tokenUrl,
          ...(providerForm.revocationUrl ? { revocationUrl: providerForm.revocationUrl } : {}),
        },
      });
      const detail = result.checks
        .map((check) => `${check.endpoint}: ${check.status ?? "تعذر الوصول"}`)
        .join(" · ");
      if (result.ok) toast.success(`نقاط النهاية قابلة للوصول (${detail}).`);
      else toast.error(`فشل فحص نقطة أو أكثر (${detail}).`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "تعذر اختبار نقاط المزود.");
    } finally {
      setProviderBusy(false);
    }
  }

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

  function handleReceive(app: IntegrationSummary) {
    if (app.inboundStatus === "connected") return;
    toast.info(
      `لبدء استقبال ${app.name}، ابدأ التفويض من التطبيق الشريك. سيظهر الاتصال هنا تلقائيًا بعد موافقة الحسابين.`,
    );
  }

  async function confirmDisconnect() {
    if (!disconnectTarget) return;
    const target = disconnectTarget;
    setBusyApp(target.appId);
    try {
      const result = await disconnectApp({
        data: { appId: target.appId, direction: disconnectDirection },
      });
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
        <span className="text-xs text-muted-foreground">إدارة الاتصال بالمزودات الخارجية</span>
      </summary>
      <div className="space-y-3 pt-4">
        <p className="text-sm text-muted-foreground">{subtitle}</p>

        {adminMode && (
          <details className="rounded-xl border border-border bg-card p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold [&::-webkit-details-marker]:hidden">
              إعداد مزود OAuth يدويًا
              <span className="mr-2 text-xs font-normal text-muted-foreground">(اختياري)</span>
            </summary>
            <Card className="mt-4">
              <CardContent className="space-y-4 p-4">
                <div>
                  <h3 className="font-semibold">
                    {providerForm.appId ? "تعديل إعدادات المزود" : "إضافة مزود OAuth يدويًا"}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    انسخ القيم من OAuth Server لدى المزود. رابط Callback أدناه ثابت لهذا النشر،
                    ويُسجّل لدى خادم المزود. السر لا يظهر بعد الحفظ.
                  </p>
                </div>
                <form className="space-y-4" onSubmit={(event) => void saveProviderSettings(event)}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="oauth-provider-name">اسم الاتصال</Label>
                      <Input
                        id="oauth-provider-name"
                        value={providerForm.name}
                        maxLength={120}
                        required
                        onChange={(event) => updateProviderForm("name", event.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="oauth-provider-issuer">Base URL / Issuer (اختياري)</Label>
                      <Input
                        id="oauth-provider-issuer"
                        dir="ltr"
                        className="text-left"
                        placeholder="https://auth.example.com"
                        value={providerForm.issuerUrl}
                        onChange={(event) => updateProviderForm("issuerUrl", event.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="oauth-provider-metadata">
                        Discovery / Metadata URL (اختياري)
                      </Label>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <Input
                          id="oauth-provider-metadata"
                          dir="ltr"
                          className="text-left"
                          placeholder="https://auth.example.com/.well-known/oauth-authorization-server"
                          value={providerForm.metadataUrl}
                          onChange={(event) =>
                            updateProviderForm("metadataUrl", event.target.value)
                          }
                        />
                        <Button
                          type="button"
                          variant="outline"
                          disabled={providerBusy || !providerForm.metadataUrl.trim()}
                          onClick={() => void importMetadata()}
                        >
                          قراءة Metadata
                        </Button>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        القراءة تجلب Metadata عبر الخادم؛ راجع القيم المستوردة قبل حفظها.
                      </p>
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="oauth-provider-authorize">Authorization URL</Label>
                      <Input
                        id="oauth-provider-authorize"
                        dir="ltr"
                        className="text-left"
                        value={providerForm.authorizationUrl}
                        required
                        onChange={(event) =>
                          updateProviderForm("authorizationUrl", event.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="oauth-provider-token">Token URL</Label>
                      <Input
                        id="oauth-provider-token"
                        dir="ltr"
                        className="text-left"
                        value={providerForm.tokenUrl}
                        required
                        onChange={(event) => updateProviderForm("tokenUrl", event.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="oauth-provider-revoke">Revocation URL (اختياري)</Label>
                      <Input
                        id="oauth-provider-revoke"
                        dir="ltr"
                        className="text-left"
                        value={providerForm.revocationUrl}
                        onChange={(event) =>
                          updateProviderForm("revocationUrl", event.target.value)
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="oauth-provider-client-id">Client ID</Label>
                      <Input
                        id="oauth-provider-client-id"
                        dir="ltr"
                        className="text-left"
                        value={providerForm.clientId}
                        required
                        autoComplete="off"
                        onChange={(event) => updateProviderForm("clientId", event.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="oauth-provider-client-secret">Client Secret</Label>
                      <Input
                        id="oauth-provider-client-secret"
                        type="password"
                        dir="ltr"
                        className="text-left"
                        value={providerForm.clientSecret}
                        autoComplete="new-password"
                        placeholder={
                          providerForm.appId ? "اتركه فارغًا للإبقاء على السر الحالي" : "أدخل السر"
                        }
                        onChange={(event) => updateProviderForm("clientSecret", event.target.value)}
                      />
                      {providerForm.appId && (
                        <label className="flex items-center gap-2 text-xs text-muted-foreground">
                          <input
                            type="checkbox"
                            checked={providerForm.clearClientSecret}
                            onChange={(event) =>
                              updateProviderForm("clearClientSecret", event.target.checked)
                            }
                          />
                          مسح السر المخزن (يُتاح فقط عند اختيار مصادقة بدون سر)
                        </label>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="oauth-provider-auth-method">مصادقة Token Endpoint</Label>
                      <select
                        id="oauth-provider-auth-method"
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={providerForm.tokenEndpointAuthMethod}
                        onChange={(event) =>
                          updateProviderForm(
                            "tokenEndpointAuthMethod",
                            event.target.value as ProviderFormState["tokenEndpointAuthMethod"],
                          )
                        }
                      >
                        <option value="client_secret_basic">client_secret_basic</option>
                        <option value="client_secret_post">client_secret_post</option>
                        <option value="none">none (عميل عام)</option>
                      </select>
                    </div>
                    <div className="space-y-1.5 sm:col-span-2">
                      <Label htmlFor="oauth-provider-scopes">
                        Scopes (افصل بينها بمسافة أو فاصلة)
                      </Label>
                      <Textarea
                        id="oauth-provider-scopes"
                        dir="ltr"
                        className="text-left"
                        rows={2}
                        value={providerForm.scopes}
                        onChange={(event) => updateProviderForm("scopes", event.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 border-t pt-3">
                    <Button type="submit" disabled={providerBusy}>
                      {providerForm.appId ? "حفظ التعديلات" : "حفظ إعداد المزود"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={
                        providerBusy || !providerForm.authorizationUrl || !providerForm.tokenUrl
                      }
                      onClick={() => void testProviderEndpoints()}
                    >
                      اختبار نقاط الخدمة
                    </Button>
                    {providerForm.appId && (
                      <Button
                        type="button"
                        variant="ghost"
                        disabled={providerBusy}
                        onClick={() => setProviderForm(emptyProviderForm)}
                      >
                        إلغاء التعديل
                      </Button>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    هذا التنفيذ يدعم Authorization Code مع PKCE S256، وResponse Type ‏code، وGrant
                    Types authorization_code وrefresh_token. لا تُرسل الأسرار أو الرموز إلى المتصفح
                    بعد الحفظ.
                  </p>
                </form>
              </CardContent>
            </Card>
          </details>
        )}

        {callbackUrl !== undefined && (
          <details className="rounded-xl border border-border bg-card p-4">
            <summary className="cursor-pointer list-none text-sm font-semibold [&::-webkit-details-marker]:hidden">
              رابط Callback الخاص بـ Modrator
            </summary>
            <Card className="mt-4">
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
          </details>
        )}

        <details className="rounded-xl border border-border bg-card p-4">
          <summary className="cursor-pointer list-none text-sm font-semibold [&::-webkit-details-marker]:hidden">
            المزودات والاتصالات الحالية
          </summary>
          <div className="space-y-3 pt-4">
            <p className="text-xs text-muted-foreground">
              تظهر هنا التطبيقات المعتمدة والمهيأة فقط. تُدار إعدادات OAuth من مساحة الأدمن، ولا يُطلب
              من المستخدم إدخال Client Secret أو أي بيانات تهيئة.
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              {visibleIntegrations.map((app) => {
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
                              {app.clientConfig.clientSecretConfigured
                                ? "مهيأ على الخادم"
                                : "غير مهيأ"}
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
                              {app.clientConfig.grantTypes.join(", ")} ·{" "}
                              {app.clientConfig.pkceMethod} ·{" "}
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

                      <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Button
                            className="h-10 w-full text-sm"
                            variant={app.outboundStatus === "connected" ? "outline" : "default"}
                            disabled={isBusy || !app.canConnect}
                            onClick={() => {
                              if (app.outboundStatus === "connected") {
                                setDisconnectDirection("outbound");
                                setDisconnectTarget(app);
                              } else void handleConnect(app);
                            }}
                          >
                            {isBusy ? (
                              <LoaderCircle className="ml-2 h-4 w-4 animate-spin" />
                            ) : (
                              <Link2 className="ml-2 h-4 w-4" />
                            )}
                            {app.outboundStatus === "connected"
                              ? "فصل الاتصال"
                              : app.outboundStatus === "needs_reauth"
                                ? "إعادة الاتصال"
                                : "اتصال"}
                          </Button>
                          <div className="text-center">
                            <StatusBadge status={app.outboundStatus} />
                          </div>
                        </div>
                        <div className="space-y-2">
                          <Button
                            className="h-10 w-full text-sm"
                            variant={app.inboundStatus === "connected" ? "outline" : "secondary"}
                            disabled={isBusy || !app.canReceive}
                            onClick={() => {
                              if (app.inboundStatus === "connected") {
                                setDisconnectDirection("inbound");
                                setDisconnectTarget(app);
                              } else handleReceive(app);
                            }}
                          >
                            {isBusy ? (
                              <LoaderCircle className="ml-2 h-4 w-4 animate-spin" />
                            ) : app.inboundStatus === "connected" ? (
                              <Unlink className="ml-2 h-4 w-4" />
                            ) : (
                              <Link2 className="ml-2 h-4 w-4" />
                            )}
                            {app.inboundStatus === "connected" ? "فصل الاستقبال" : "استقبال"}
                          </Button>
                          <div className="text-center">
                            <StatusBadge status={app.inboundStatus} />
                          </div>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        </details>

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
