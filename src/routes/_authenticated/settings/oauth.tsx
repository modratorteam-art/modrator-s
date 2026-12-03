import { createFileRoute, redirect } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { AppLayout } from "../app";
import {
  AlertTriangle,
  Check,
  Clipboard,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  LoaderCircle,
  Plus,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { OAuthClientPanel, oauthIntegrationsQueryOptions } from "@/components/oauth-client-panel";
import { getPlatformRole } from "@/lib/billing.functions";
import { OAUTH_SCOPES, type ApprovedAppId } from "@/lib/oauth/apps";
import type { ManagedOAuthClient } from "@/lib/oauth/admin.server";
import {
  createOAuthAdminClientFn,
  getOAuthAdminOverviewFn,
  initializeOAuthEncryptionKeyFn,
  importLegacyOAuthAdminClientFn,
  revealOAuthAdminClientSecretFn,
  rotateOAuthAdminClientSecretFn,
  updateOAuthAdminClientFn,
} from "@/lib/oauth/admin.functions";

const overviewQueryOptions = queryOptions({
  queryKey: ["oauth-admin-overview"],
  queryFn: () => getOAuthAdminOverviewFn(),
});

export const Route = createFileRoute("/_authenticated/settings/oauth")({
  head: () => ({
    meta: [
      { title: "بيانات استقبال OAuth | Modrator" },
      {
        name: "description",
        content: "إدارة التطبيقات المخولة بالاتصال بـ Modrator وإعدادات OAuth الواردة.",
      },
    ],
  }),
  beforeLoad: async () => {
    const role = await getPlatformRole();
    if (!role.isAdmin) throw redirect({ to: "/app" });
  },
  loader: async ({ context }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(overviewQueryOptions),
      context.queryClient.ensureQueryData(oauthIntegrationsQueryOptions),
    ]);
  },
  component: OAuthAdminPage,
});

type FormState = {
  name: string;
  description: string;
  redirectUris: string;
  scopes: string[];
  isPublic: boolean;
  isActive: boolean;
};

const emptyForm: FormState = {
  name: "",
  description: "",
  redirectUris: "",
  scopes: ["integration.connect"],
  isPublic: false,
  isActive: true,
};

function OAuthAdminPage() {
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(overviewQueryOptions);
  const createClient = useServerFn(createOAuthAdminClientFn);
  const initializeEncryptionKey = useServerFn(initializeOAuthEncryptionKeyFn);
  const updateClient = useServerFn(updateOAuthAdminClientFn);
  const importLegacyClient = useServerFn(importLegacyOAuthAdminClientFn);
  const revealSecret = useServerFn(revealOAuthAdminClientSecretFn);
  const rotateSecret = useServerFn(rotateOAuthAdminClientSecretFn);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [editing, setEditing] = useState<ManagedOAuthClient | null>(null);
  const [busy, setBusy] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [secretText, setSecretText] = useState<{
    clientId: string;
    secret: string;
    label: string;
  } | null>(null);
  const [visibleSecrets, setVisibleSecrets] = useState<Record<string, string | null>>({});
  const [showInactiveClients, setShowInactiveClients] = useState(false);

  const activeClients = data.clients.filter((client) => client.isActive);
  const displayedClients = showInactiveClients ? data.clients : activeClients;
  const selectedClient =
    (showInactiveClients
      ? data.clients.find((client) => client.id === selectedId)
      : activeClients.find((client) => client.id === selectedId)) ??
    activeClients[0] ??
    data.clients[0] ??
    null;
  const unimportedLegacyClients = data.legacyClients.filter((client) => !client.imported);
  const displayedSecret = selectedClient ? (visibleSecrets[selectedClient.id] ?? null) : null;

  const transferBundle = useMemo(() => {
    if (!data.issuer || !selectedClient) return null;
    return {
      application: "دفتر",
      base_url: data.issuer,
      oauth_issuer: data.issuer,
      authorization_url: `${data.issuer}/oauth/authorize`,
      token_url: `${data.issuer}/api/public/oauth/token`,
      revocation_url: `${data.issuer}/api/public/oauth/revoke`,
      discovery_url: `${data.issuer}/api/public/oauth/metadata`,
      client_id: selectedClient.clientId,
      ...(displayedSecret ? { client_secret: displayedSecret } : {}),
      redirect_uris: selectedClient.redirectUris,
      scopes: selectedClient.allowedScopes,
      pkce: { required: true, method: "S256" },
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_methods: selectedClient.isPublic
        ? ["none"]
        : ["client_secret_basic", "client_secret_post"],
      https_required: data.issuer.startsWith("https://"),
    };
  }, [data.issuer, selectedClient, displayedSecret]);

  async function copyValue(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`تم نسخ ${label}.`);
    } catch {
      toast.error("تعذر النسخ تلقائيًا. حدّد النص وانسخه يدويًا.");
    }
  }

  async function refreshOverview() {
    await queryClient.invalidateQueries({ queryKey: ["oauth-admin-overview"] });
  }
  async function initializeEncryptionKeyInVault() {
    setBusy(true);
    try {
      const result = await initializeEncryptionKey();
      if (!result.status.ready) throw new Error("oauth_vault_initialization_failed");
      toast.success(
        result.initialized
          ? "تم إنشاء مفتاح OAuth وحفظه في Supabase Vault على الخادم."
          : "مفتاح OAuth موجود مسبقاً ولم يتم تدويره.",
      );
      await refreshOverview();
    } catch (error) {
      toast.error(messageForError(error));
    } finally {
      setBusy(false);
    }
  }

  function resetForm() {
    setForm(emptyForm);
    setEditing(null);
  }

  async function submitForm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    const payload = {
      name: form.name,
      description: form.description,
      redirectUris: form.redirectUris
        .split(/\r?\n/)
        .map((value) => value.trim())
        .filter(Boolean),
      allowedScopes: form.scopes as (typeof OAUTH_SCOPES)[number][],
      ...(editing
        ? { id: editing.id, isActive: form.isActive }
        : { isPublic: form.isPublic, isActive: form.isActive }),
    };
    try {
      if (editing) {
        const result = await updateClient({ data: payload });
        setSelectedId(result.id);
        toast.success("تم تحديث تسجيل التطبيق.");
      } else {
        const result = await createClient({ data: payload });
        setSelectedId(result.client.id);
        setSecretText(
          result.clientSecret
            ? {
                clientId: result.client.clientId,
                secret: result.clientSecret,
                label: "سر العميل الجديد",
              }
            : null,
        );
        toast.success("تم إنشاء تسجيل OAuth.");
      }
      resetForm();
      await refreshOverview();
    } catch (error) {
      toast.error(messageForError(error));
    } finally {
      setBusy(false);
    }
  }

  function beginEdit(client: ManagedOAuthClient) {
    setEditing(client);
    setForm({
      name: client.name,
      description: client.description,
      redirectUris: client.redirectUris.join("\n"),
      scopes: [...client.allowedScopes],
      isPublic: client.isPublic,
      isActive: client.isActive,
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function importLegacy(appId: ApprovedAppId) {
    setBusy(true);
    try {
      const result = await importLegacyClient({ data: { appId } });
      setSelectedId(result.id);
      toast.success(
        "تم نقل تسجيل التطبيق من إعدادات البيئة إلى إدارة قاعدة البيانات مع الحفاظ على بياناته.",
      );
      await refreshOverview();
    } catch (error) {
      toast.error(messageForError(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleReveal(client: ManagedOAuthClient) {
    if (visibleSecrets[client.id]) {
      setVisibleSecrets((current) => ({ ...current, [client.id]: null }));
      return;
    }
    setBusy(true);
    try {
      const result = await revealSecret({ data: { id: client.id } });
      setVisibleSecrets((current) => ({ ...current, [client.id]: result.clientSecret }));
      if (result.clientSecret)
        toast.success("تم كشف السر لهذا العرض فقط. لا تشاركه إلا مع مسؤول التطبيق الطرفي.");
      else toast.message("هذا تطبيق عام ولا يستخدم Client Secret.");
    } catch (error) {
      toast.error(messageForError(error));
    } finally {
      setBusy(false);
    }
  }

  async function rotate(client: ManagedOAuthClient) {
    const confirmed = window.confirm(
      `تدوير Client Secret لـ «${client.name}»؟ يجب تحديث إعدادات التطبيق الطرفي فورًا؛ لن يستطيع استخدام السر القديم لتجديد الرموز أو استبدال رموز التفويض. قد تبقى رموز الوصول الصادرة سابقًا صالحة حتى انتهاء مدتها.`,
    );
    if (!confirmed) return;
    setBusy(true);
    try {
      const result = await rotateSecret({ data: { id: client.id } });
      setVisibleSecrets((current) => ({ ...current, [client.id]: result.clientSecret }));
      setSecretText({
        clientId: client.clientId,
        secret: result.clientSecret,
        label: "Client Secret الجديد",
      });
      toast.success("دُوّر السر. انسخه وسلّمه لمسؤول التطبيق الطرفي الآن.");
      await refreshOverview();
    } catch (error) {
      toast.error(messageForError(error));
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(client: ManagedOAuthClient) {
    const next = !client.isActive;
    const warning = next
      ? `تفعيل «${client.name}» والسماح به ببدء اتصالات OAuth؟`
      : `تعطيل «${client.name}»؟ سيُبطل ذلك رموز التفويض والرموز الصادرة واتصالاته الحالية.`;
    if (!window.confirm(warning)) return;
    setBusy(true);
    try {
      await updateClient({
        data: {
          id: client.id,
          name: client.name,
          description: client.description,
          redirectUris: client.redirectUris,
          allowedScopes: client.allowedScopes,
          isActive: next,
        },
      });
      toast.success(next ? "تم تفعيل التطبيق." : "تم تعطيل التطبيق وإبطال اتصالاته الواردة.");
      await refreshOverview();
    } catch (error) {
      toast.error(messageForError(error));
    } finally {
      setBusy(false);
    }
  }

  function toggleScope(scope: string, checked: boolean) {
    setForm((current) => ({
      ...current,
      scopes: checked
        ? [...current.scopes, scope]
        : current.scopes.filter((item) => item !== scope),
    }));
  }

  return (
    <AppLayout>
      <div className="w-full space-y-6" dir="rtl">
        <header className="space-y-2">
          <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-foreground">بيانات استقبال OAuth</h1>
              <p className="text-sm text-muted-foreground">
                إعدادات خادم Modrator وتسجيل التطبيقات التي تطلب الربط به.
              </p>
            </div>
          </div>
        </header>

        <OAuthClientPanel adminMode callbackUrl={data.clientCallbackUrl} />

        <details className="rounded-xl border border-border bg-card p-4 sm:p-5" dir="rtl">
          <summary className="flex cursor-pointer list-none flex-col gap-1 sm:flex-row sm:items-center sm:justify-between [&::-webkit-details-marker]:hidden">
            <span className="text-lg font-semibold text-foreground">
              استقبال OAuth — OAuth Server
            </span>
            <span className="text-xs text-muted-foreground">اضغط لإدارة الاتصالات الواردة</span>
          </summary>
          <div className="space-y-6 pt-4">
            {!data.issuer && (
              <div className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <b>لم يُحدَّد OAuth Issuer آمن لهذا النشر.</b>
                  <p className="mt-1">
                    في بيئة الإنتاج لا نولّد الروابط من Host الطلب. اضبط OAUTH_ISSUER_URL إلى عنوان
                    النطاق الرسمي، أو استخدم قيمة منصة استضافة موثوقة يدعمها التطبيق. ستظل صفحة
                    الإدارة بلا روابط جاهزة حتى ذلك الحين.
                  </p>
                </div>
              </div>
            )}
            {!data.encryptionKeyStatus.ready && (
              <div className="flex gap-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-foreground">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
                <div>
                  <b>
                    {data.encryptionKeyStatus.state === "invalid"
                      ? "مفتاح التشفير غير صالح."
                      : data.encryptionKeyStatus.state === "unavailable"
                        ? "تعذر الوصول إلى مخزن أسرار OAuth."
                        : "مفتاح التشفير غير مهيأ."}
                  </b>
                  <p className="mt-1">
                    لا يمكن إنشاء Confidential Client أو استخدام تدفقات OAuth التي تخزن أسراراً مشفرة
                    حتى يتوفر مفتاح ثابت على الخادم. لا يُرسل المفتاح إلى المتصفح ولا يُدوّر تلقائياً.
                    {data.encryptionKeyStatus.state === "invalid" ? (
                      <>
                        {" "}
                        صحّح متغير <code dir="ltr">OAUTH_TOKEN_ENCRYPTION_KEY</code> ليكون 32 حرفاً
                        عشوائياً على الأقل، أو أزله إن أردت استخدام Vault.
                      </>
                    ) : data.encryptionKeyStatus.state === "unavailable" ? (
                      <>
                        {" "}
                        تحقق من اتصال Supabase ومن نشر migration الخاص بـVault؛ ويمكن بدلاً من ذلك
                        إعداد <code dir="ltr">OAUTH_TOKEN_ENCRYPTION_KEY</code> في مخزن أسرار بيئة
                        التشغيل.
                      </>
                    ) : (
                      <>
                        {" "}
                        يمكنك تهيئته الآن في Supabase Vault. أو أعد توليد مفتاح ثابت بمولّد آمن (مثال{" "}
                        <code dir="ltr">openssl rand -base64 48</code>) واحفظه في مخزن أسرار الخادم
                        باسم <code dir="ltr">OAUTH_TOKEN_ENCRYPTION_KEY</code>. لا تلصقه هنا ولا
                        تحفظه في المستودع؛ لا ينشئ التطبيق مفتاحاً مؤقتاً.
                      </>
                    )}
                  </p>
                  {data.encryptionKeyStatus.state === "unconfigured" && (
                    <Button
                      type="button"
                      className="mt-3"
                      disabled={busy}
                      onClick={initializeEncryptionKeyInVault}
                    >
                      {busy && <LoaderCircle className="ml-2 h-4 w-4 animate-spin" />}
                      تهيئة مفتاح ثابت في Supabase Vault
                    </Button>
                  )}
                </div>
              </div>
            )}
            {data.encryptionKeyStatus.ready && (
              <div className="flex gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100">
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
                <div>
                  <b>مفتاح تشفير OAuth جاهز على الخادم.</b>
                  <p className="mt-1">
                    المصدر: <code>{data.encryptionKeyStatus.source}</code>. لا تعرض هذه الصفحة قيمة
                    المفتاح أو أي جزء منها.
                  </p>
                </div>
              </div>
            )}

            <details className="rounded-xl border border-border bg-card p-4" dir="rtl">
              <summary className="cursor-pointer list-none text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                إعدادات خادم Modrator والتفاصيل الفنية
                <span className="mr-2 text-xs font-normal text-muted-foreground">(اختياري)</span>
              </summary>
              <section className="space-y-3 pt-4">
                <SectionTitle
                  title="إعدادات خادم Modrator"
                  subtitle="مصدرها Metadata نفسه؛ لا تُنشأ من Host يرسله العميل."
                />
                <Card>
                  <CardContent className="grid gap-4 p-4 sm:grid-cols-2">
                    <CopyField
                      label="Base URL / OAuth Issuer"
                      value={data.issuer ?? "غير متاح في بيئة التشغيل الحالية"}
                      onCopy={() => data.issuer && copyValue(data.issuer, "Issuer")}
                    />
                    <CopyField
                      label="Authorization URL"
                      value={data.metadata?.authorization_endpoint ?? "—"}
                      onCopy={() =>
                        data.metadata?.authorization_endpoint &&
                        copyValue(data.metadata.authorization_endpoint, "Authorization URL")
                      }
                    />
                    <CopyField
                      label="Token URL"
                      value={data.metadata?.token_endpoint ?? "—"}
                      onCopy={() =>
                        data.metadata?.token_endpoint &&
                        copyValue(data.metadata.token_endpoint, "Token URL")
                      }
                    />
                    <CopyField
                      label="Revocation URL"
                      value={data.metadata?.revocation_endpoint ?? "—"}
                      onCopy={() =>
                        data.metadata?.revocation_endpoint &&
                        copyValue(data.metadata.revocation_endpoint, "Revoke URL")
                      }
                    />
                    <CopyField
                      label="Discovery / Metadata URL"
                      value={data.metadataUrl ?? "—"}
                      onCopy={() =>
                        data.metadataUrl && copyValue(data.metadataUrl, "Discovery URL")
                      }
                    />
                    <CopyField
                      label="مسار الموافقة"
                      value={
                        data.issuer
                          ? `${data.issuer}/oauth/authorize`
                          : "/oauth/authorize (المضيف غير مكتشف)"
                      }
                      onCopy={() =>
                        data.issuer && copyValue(`${data.issuer}/oauth/authorize`, "مسار الموافقة")
                      }
                    />
                    <div className="sm:col-span-2 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted-foreground">
                      <span>OAuth 2.0 Authorization Code + Refresh Token</span>
                      <span>PKCE إلزامي: S256 فقط</span>
                      <span>
                        HTTPS: {data.issuer?.startsWith("https://") ? "مطلوب" : "غير مؤكد"}
                      </span>
                      <span>
                        المصادقة: client_secret_basic / client_secret_post / none للعملاء العامة
                      </span>
                    </div>
                    <div className="sm:col-span-2 flex flex-wrap gap-2">
                      {data.scopes.map((item) => (
                        <span key={item.scope} className="rounded-full bg-muted px-3 py-1 text-xs">
                          <b dir="ltr">{item.scope}</b> — {item.description}
                        </span>
                      ))}
                    </div>
                    {data.metadata && (
                      <div className="sm:col-span-2 flex flex-wrap gap-2">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            copyValue(JSON.stringify(data.metadata, null, 2), "Metadata كاملة")
                          }
                        >
                          <Copy className="ml-2 h-4 w-4" />
                          نسخ Metadata
                        </Button>
                        <a
                          href={data.metadataUrl ?? undefined}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-9 items-center rounded-md border px-3 text-sm hover:bg-accent"
                        >
                          <Link2 className="ml-2 h-4 w-4" />
                          فتح Discovery
                        </a>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </section>
            </details>

            <details className="rounded-xl border border-border bg-card p-4">
              <summary className="cursor-pointer list-none text-sm font-semibold [&::-webkit-details-marker]:hidden">
                {editing ? `تعديل تسجيل: ${editing.name}` : "تسجيل تطبيق طرفي"}
                <span className="mr-2 text-xs font-normal text-muted-foreground">
                  إضافة أو تعديل تطبيق
                </span>
              </summary>
              <Card className="mt-4">
                <CardContent className="p-4 md:p-6">
                  <form onSubmit={submitForm} className="space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="oauth-client-name">اسم التطبيق</Label>
                        <Input
                          id="oauth-client-name"
                          value={form.name}
                          maxLength={100}
                          required
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                          placeholder="مثال: مودريتور"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="oauth-client-description">وصف مختصر</Label>
                        <Input
                          id="oauth-client-description"
                          value={form.description}
                          maxLength={300}
                          onChange={(e) => setForm({ ...form, description: e.target.value })}
                          placeholder="الغرض من التكامل"
                        />
                      </div>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="oauth-client-redirects">
                        Redirect URI(s) معتمدة — رابط واحد بكل سطر
                      </Label>
                      <Textarea
                        id="oauth-client-redirects"
                        value={form.redirectUris}
                        required
                        rows={3}
                        dir="ltr"
                        className="w-full text-left"
                        onChange={(e) => setForm({ ...form, redirectUris: e.target.value })}
                        placeholder="https://partner.example.com/oauth/callback"
                      />
                      <p className="text-xs text-muted-foreground">
                        تطابق حرفي؛ في الإنتاج تُقبل روابط HTTPS فقط. لا تستخدم wildcard.
                      </p>
                    </div>
                    <fieldset className="space-y-2">
                      <legend className="text-sm font-medium">
                        الصلاحيات التي يسمح للتطبيق بطلبها
                      </legend>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {data.scopes.map((item) => (
                          <label
                            key={item.scope}
                            className="flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm"
                          >
                            <Checkbox
                              checked={form.scopes.includes(item.scope)}
                              onCheckedChange={(checked) =>
                                toggleScope(item.scope, checked === true)
                              }
                            />
                            <span>
                              <b dir="ltr" className="block">
                                {item.scope}
                              </b>
                              <span className="text-muted-foreground">{item.description}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <div className="flex flex-col gap-3 text-sm sm:flex-row">
                      {!editing && (
                        <label className="flex min-w-0 items-center gap-2">
                          <Checkbox
                            checked={form.isPublic}
                            onCheckedChange={(checked) =>
                              setForm({ ...form, isPublic: checked === true })
                            }
                          />
                          تطبيق عام بلا Client Secret (PKCE يظل إلزاميًا)
                        </label>
                      )}
                      <label className="flex min-w-0 items-center gap-2">
                        <Checkbox
                          checked={form.isActive}
                          onCheckedChange={(checked) =>
                            setForm({ ...form, isActive: checked === true })
                          }
                        />
                        التسجيل فعال
                      </label>
                    </div>
                    {!editing && (
                      <p className="text-xs text-muted-foreground">
                        يُختار «عام» للتطبيقات المثبتة أو التي تعمل في المتصفح ولا تستطيع حفظ سرّ
                        بأمان؛ لا يُرسل لها Client Secret، ويظل PKCE إلزامياً. أما التطبيق الذي يملك
                        خادماً آمناً لحفظ الاعتمادات فالأصل تسجيله Confidential، وهذا المسار لا يتطلب
                        اختيار «عام» بعد تهيئة مفتاح التشفير.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="submit"
                        disabled={
                          busy || (!editing && !data.encryptionKeyStatus.ready && !form.isPublic)
                        }
                      >
                        {busy && <LoaderCircle className="ml-2 h-4 w-4 animate-spin" />}
                        {editing ? (
                          "حفظ التعديلات"
                        ) : (
                          <>
                            <Plus className="ml-2 h-4 w-4" />
                            إنشاء تسجيل OAuth
                          </>
                        )}
                      </Button>
                      {editing && (
                        <Button type="button" variant="outline" onClick={resetForm}>
                          إلغاء التعديل
                        </Button>
                      )}
                    </div>
                    {!editing && !form.isPublic && !data.encryptionKeyStatus.ready && (
                      <p className="text-sm text-destructive" role="status">
                        لا يمكن إنشاء Confidential Client بأمان قبل تهيئة مفتاح تشفير خادمي (
                        {data.encryptionKeyStatus.state === "invalid"
                          ? "القيمة الحالية أقصر من 32 حرفًا"
                          : data.encryptionKeyStatus.state === "unavailable"
                            ? "مخزن الأسرار غير متاح"
                            : "لم يُهيأ بعد"}
                        ). هيّئه من زر Vault أعلاه أو أضف المتغير إلى مخزن أسرار الخادم؛ لا تختَر
                        تطبيقاً عاماً لتجاوز ذلك.
                      </p>
                    )}
                  </form>
                </CardContent>
              </Card>
            </details>

            {secretText && (
              <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                <div className="flex items-start gap-3">
                  <KeyRound className="mt-0.5 h-5 w-5 text-primary" />
                  <div className="min-w-0 flex-1 space-y-2">
                    <p className="font-semibold">
                      {secretText.label} — انسخه الآن وسلّمه عبر قناة آمنة
                    </p>
                    <p className="text-sm text-muted-foreground">
                      لن تتم إعادة عرضه تلقائيًا بعد مغادرة هذه الصفحة. لا ترسله في سجل محادثات عام.
                    </p>
                    <CopyField
                      label="Client ID"
                      value={secretText.clientId}
                      onCopy={() => copyValue(secretText.clientId, "Client ID")}
                    />
                    <CopyField
                      label="Client Secret"
                      value={secretText.secret}
                      secret
                      onCopy={() => copyValue(secretText.secret, "Client Secret")}
                    />
                  </div>
                  <Button variant="ghost" size="sm" onClick={() => setSecretText(null)}>
                    إخفاء
                  </Button>
                </div>
              </div>
            )}

            <details className="rounded-xl border border-border bg-card p-4">
              <summary className="cursor-pointer list-none text-sm font-semibold [&::-webkit-details-marker]:hidden">
                التسجيلات المُدارة
                <span className="mr-2 text-xs font-normal text-muted-foreground">
                  {displayedClients.length} من {data.clients.length} ظاهر
                </span>
              </summary>
              <section className="space-y-3 pt-4">
                <SectionTitle
                  title="التسجيلات المُدارة"
                  subtitle={`${displayedClients.length} من ${data.clients.length} تسجيل ظاهر — الأسرار لا تُرسل في قائمة التسجيلات.`}
                />
                {data.clients.length > 0 && (
                  <label className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Switch
                      checked={showInactiveClients}
                      onCheckedChange={setShowInactiveClients}
                    />
                    {showInactiveClients ? "عرض كل التطبيقات" : "الفعالة فقط"}
                  </label>
                )}
                {displayedClients.length === 0 ? (
                  <Card>
                    <CardContent className="p-5 text-sm text-muted-foreground">
                      لا توجد تسجيلات فعالة حاليًا. فعّل «عرض كل التطبيقات» لرؤية التسجيلات المعطلة،
                      أو أنشئ تسجيلًا جديدًا أعلاه.
                    </CardContent>
                  </Card>
                ) : (
                  <div className="grid gap-4 lg:grid-cols-2">
                    {displayedClients.map((client) => (
                      <Card key={client.id} className={client.isActive ? "" : "opacity-75"}>
                        <CardContent className="space-y-4 p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2">
                                <h3 className="text-lg font-bold">{client.name}</h3>
                                <span
                                  className={`rounded-full px-2.5 py-1 text-xs ${client.isActive ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}
                                >
                                  {client.isActive ? "فعال" : "معطل"}
                                </span>
                              </div>
                              <p className="mt-1 text-xs text-muted-foreground">
                                أنشئ في {formatDate(client.createdAt)}
                                {client.lastSecretRotatedAt
                                  ? ` · آخر تدوير ${formatDate(client.lastSecretRotatedAt)}`
                                  : ""}
                              </p>
                              <p className="mt-1 text-sm text-muted-foreground">
                                {client.description || "دون وصف"}
                              </p>
                            </div>
                            <div className="flex gap-1">
                              <Button variant="outline" size="sm" onClick={() => beginEdit(client)}>
                                تعديل
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                aria-label={client.isActive ? "تعطيل" : "تفعيل"}
                                title={client.isActive ? "تعطيل وإبطال الاتصالات" : "تفعيل"}
                                onClick={() => toggleActive(client)}
                                disabled={busy}
                              >
                                {client.isActive ? (
                                  <ShieldOff className="h-4 w-4 text-destructive" />
                                ) : (
                                  <ShieldCheck className="h-4 w-4 text-primary" />
                                )}
                              </Button>
                            </div>
                          </div>
                          <CopyField
                            label="Client ID"
                            value={client.clientId}
                            onCopy={() => copyValue(client.clientId, "Client ID")}
                          />
                          <div className="space-y-1">
                            <p className="text-xs font-medium text-muted-foreground">
                              Redirect URIs
                            </p>
                            {client.redirectUris.map((uri) => (
                              <p
                                key={uri}
                                dir="ltr"
                                className="break-all rounded bg-muted/60 px-2 py-1 text-left text-xs"
                              >
                                {uri}
                              </p>
                            ))}
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {client.allowedScopes.map((scope) => (
                              <span
                                key={scope}
                                dir="ltr"
                                className="rounded bg-muted px-2 py-1 text-xs"
                              >
                                {scope}
                              </span>
                            ))}
                          </div>
                          <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:flex-wrap">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setSelectedId(client.id);
                              }}
                            >
                              <Clipboard className="ml-2 h-4 w-4" />
                              اختيار لحزمة التسليم
                            </Button>
                            {!client.isPublic && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => toggleReveal(client)}
                                disabled={busy}
                              >
                                {visibleSecrets[client.id] ? (
                                  <EyeOff className="ml-2 h-4 w-4" />
                                ) : (
                                  <Eye className="ml-2 h-4 w-4" />
                                )}
                                {visibleSecrets[client.id] ? "إخفاء السر" : "كشف Client Secret"}
                              </Button>
                            )}
                            {!client.isPublic && (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => rotate(client)}
                                disabled={busy}
                              >
                                <RefreshCw className="ml-2 h-4 w-4" />
                                تدوير السر
                              </Button>
                            )}
                          </div>
                          {selectedClient?.id === client.id && (
                            <p className="flex items-center gap-1 text-xs text-primary">
                              <Check className="h-3.5 w-3.5" />
                              محدد في حزمة التسليم أدناه
                            </p>
                          )}
                        </CardContent>
                      </Card>
                    ))}
                  </div>
                )}
              </section>
            </details>

            {unimportedLegacyClients.length > 0 && (
              <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p className="font-semibold">توجد تسجيلات قديمة تحتاج نقلًا</p>
                  <p className="text-xs opacity-80">
                    انقلها إلى الإدارة الحديثة للحفاظ على التوافق دون إبقاء قسم قديم مفتوح.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {unimportedLegacyClients.map((client) => (
                      <Button
                        key={client.appId}
                        variant="outline"
                        size="sm"
                        disabled={busy || !client.redirectUris.length}
                        onClick={() => importLegacy(client.appId)}
                      >
                        {busy && <LoaderCircle className="ml-2 h-4 w-4 animate-spin" />}
                        نقل {client.name}
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            )}
            {selectedClient && transferBundle && (
              <details className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                <summary className="cursor-pointer list-none text-sm font-semibold text-primary [&::-webkit-details-marker]:hidden">
                  حزمة الربط الجاهزة للتسليم
                  <span className="mr-2 text-xs font-normal text-muted-foreground">
                    نسخ الروابط وClient ID
                  </span>
                </summary>
                <Card className="mt-4">
                  <CardContent className="space-y-4 p-4 md:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="font-bold">{selectedClient.name}</h3>
                        <p className="text-xs text-muted-foreground">
                          {selectedClient.isActive
                            ? "التسجيل فعال"
                            : "التسجيل معطل — لا تسلّم هذه الحزمة قبل تفعيله"}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <select
                          className="h-9 rounded-md border bg-background px-3 text-sm"
                          aria-label="اختر التطبيق الطرفي"
                          value={selectedClient.id}
                          onChange={(event) => setSelectedId(event.target.value)}
                        >
                          {data.clients.map((client) => (
                            <option key={client.id} value={client.id}>
                              {client.name} {client.isActive ? "" : "(معطل)"}
                            </option>
                          ))}
                        </select>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() =>
                            copyValue(JSON.stringify(transferBundle, null, 2), "حزمة الربط")
                          }
                        >
                          <Copy className="ml-2 h-4 w-4" />
                          نسخ الحزمة
                        </Button>
                      </div>
                    </div>
                    {!selectedClient.isPublic && !displayedSecret && (
                      <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                        <AlertTriangle className="ml-2 inline h-4 w-4" />
                        الحزمة لا تشمل Client Secret بعد. اكشف السر لهذا العرض لإكمالها، أو سلّمه
                        منفصلًا عبر قناة آمنة.
                      </div>
                    )}
                    <div className="space-y-3">
                      {Object.entries({
                        "Base URL / Issuer": data.issuer!,
                        "Authorization URL": transferBundle.authorization_url,
                        "Token URL": transferBundle.token_url,
                        "Revoke URL": transferBundle.revocation_url,
                        "Discovery URL": transferBundle.discovery_url,
                        "Client ID": selectedClient.clientId,
                        "Redirect URI(s)": selectedClient.redirectUris.join("\n"),
                        Scopes: selectedClient.allowedScopes.join(" "),
                        PKCE: "Required — S256",
                        "Token Endpoint Auth":
                          transferBundle.token_endpoint_auth_methods.join(" / "),
                      }).map(([label, value]) => (
                        <CopyField
                          key={label}
                          label={label}
                          value={value}
                          onCopy={() => copyValue(value, label)}
                        />
                      ))}
                      {displayedSecret && (
                        <CopyField
                          label="Client Secret"
                          value={displayedSecret}
                          secret
                          onCopy={() => copyValue(displayedSecret, "Client Secret")}
                        />
                      )}
                    </div>
                    <pre
                      className="max-h-72 max-w-full overflow-x-auto rounded-lg bg-muted p-3 text-left text-[11px] sm:p-4 sm:text-xs"
                      dir="ltr"
                    >
                      {JSON.stringify(transferBundle, null, 2)}
                    </pre>
                    <p className="text-xs text-muted-foreground">
                      رمز التفويض يتطلب تسجيل دخول المستخدم وموافقته. Redirect URI يجب أن يطابق أحد
                      الروابط المسجلة حرفيًا. لا تسجّل الأسرار في سجلات التطبيق أو المحادثات العامة.
                    </p>
                  </CardContent>
                </Card>
              </details>
            )}

            <div className="flex items-start gap-2 rounded-lg border p-3 text-xs text-muted-foreground">
              <ShieldCheck className="h-4 w-4 shrink-0 text-primary" />
              <p>
                تُفحص صلاحية الأدمن لكل وظيفة خادمية بواسطة Supabase RPC، ولا تكفي حماية القائمة أو
                المسار. جدول العملاء محجوب عن أدوار anon وauthenticated بسياسات RLS؛ الأسرار محفوظة
                AES‑GCM ومعها بصمة تحقق فقط، وسجلات التدقيق لا تحتوي على السر.
              </p>
            </div>
          </div>
        </details>
      </div>
    </AppLayout>
  );
}

function SectionTitle({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="text-sm text-muted-foreground">{subtitle}</p>
    </div>
  );
}

function CopyField({
  label,
  value,
  onCopy,
  secret = false,
}: {
  label: string;
  value: string;
  onCopy: () => void;
  secret?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-lg border bg-background p-2.5 sm:p-3">
      <div className="min-w-0 flex-1">
        <p className="mb-1 text-[11px] font-medium text-muted-foreground">{label}</p>
        <p
          dir="ltr"
          className={`break-all select-all text-left text-xs ${secret ? "font-mono" : ""}`}
        >
          {value}
        </p>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={`نسخ ${label}`}
        title={`نسخ ${label}`}
        onClick={onCopy}
        className="h-8 w-8 shrink-0"
      >
        <Copy className="h-4 w-4" />
      </Button>
    </div>
  );
}

function formatDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString("ar-EG", { dateStyle: "medium" });
}

function messageForError(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("oauth_client_name_invalid"))
    return "اسم التطبيق مطلوب ويجب ألا يتجاوز 100 حرف.";
  if (message.includes("oauth_client_description_invalid")) return "الوصف أطول من المسموح.";
  if (message.includes("oauth_client_redirect_uri_invalid"))
    return "أدخل Redirect URI صالحًا واحدًا على الأقل (HTTPS في الإنتاج) وبحد أقصى 20.";
  if (message.includes("oauth_client_scope_invalid"))
    return "اختر صلاحية صحيحة واحدة على الأقل من القائمة.";
  if (message.includes("oauth_legacy_redirect_uri_missing"))
    return "تعذر النقل لأن إعداد Redirect URI لهذا التطبيق غير موجود في بيئة التشغيل.";
  if (message.includes("oauth_legacy_client_id_already_registered"))
    return "Client ID هذا مستخدم في تسجيل آخر.";
  if (message.includes("oauth_public_client_has_no_secret"))
    return "التطبيق العام لا يملك Client Secret لتدويره.";
  if (message.includes("missing_oauth_encryption_key"))
    return "مفتاح OAUTH_TOKEN_ENCRYPTION_KEY غير مضبوط على الخادم.";
  if (message.includes("oauth_client_not_found")) return "التسجيل غير موجود أو تمت إزالته.";
  return "تعذر تنفيذ العملية. تحقق من الإعدادات ثم أعد المحاولة.";
}
