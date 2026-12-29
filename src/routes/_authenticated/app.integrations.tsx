import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Link2, ShieldCheck, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PageHeader, ErrorState, LoadingState } from "@/components/app/states";
import { DafterDeliveryCatalog } from "@/components/app/dafter-delivery-catalog";
import {
  disconnectDafter,
  getDafterConnection,
  listGrantedOAuthApps,
  revokeGrantedOAuthApp,
  getDafterDeliveryWorkspaceSetup,
  startDafterConnection,
} from "@/lib/dafter-client.functions";
import { DafterProductMappings } from "@/components/app/dafter-product-mappings";
import { DafterIntegrationAudit } from "@/components/app/dafter-integration-audit";
import { accountQuery } from "@/lib/account";
import { hasDafterOrderWriteScope } from "@/core/integrations/dafter/scopes";

export const Route = createFileRoute("/_authenticated/app/integrations")({
  head: () => ({
    meta: [
      { title: "التكاملات — Modrator" },
      { name: "description", content: "إدارة ربط حسابك الشخصي في Modrator مع التطبيقات الخارجية" },
      { property: "og:title", content: "التكاملات — Modrator" },
      {
        property: "og:description",
        content: "ربط حساب دفتر والمنتجات وتجهيز الطلبات القديمة في مساحة عملك.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PersonalIntegrations,
});

const connectionQueryKey = ["personal-integrations", "dafter"] as const;
const grantsQueryKey = ["personal-integrations", "oauth-grants"] as const;
function dateLabel(value: string | null | undefined): string {
  if (!value) return "غير محدد";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "غير محدد"
    : date.toLocaleString("ar", { dateStyle: "medium", timeStyle: "short" });
}

function PersonalIntegrations() {
  const queryClient = useQueryClient();
  const account = useQuery(accountQuery);
  const workspace = account.data?.activeWorkspace ?? null;
  const connection = useQuery({
    queryKey: connectionQueryKey,
    queryFn: () => getDafterConnection(),
    retry: false,
  });
  const deliverySetup = useQuery({
    queryKey: ["dafter-delivery-setup", workspace?.id],
    queryFn: () => getDafterDeliveryWorkspaceSetup({ data: { workspaceId: workspace!.id } }),
    enabled: !!workspace,
    retry: false,
  });
  const grants = useQuery({
    queryKey: grantsQueryKey,
    queryFn: () => listGrantedOAuthApps(),
    retry: false,
  });
  const start = useMutation({
    mutationFn: () => {
      if (!workspace) throw new Error("اختر مساحة عمل أولاً");
      return startDafterConnection({ data: { workspaceId: workspace.id } });
    },
    onSuccess: ({ authorizeUrl }) => window.location.assign(authorizeUrl),
    onError: (error) => toast.error(error.message),
  });
  const disconnect = useMutation({
    mutationFn: () => disconnectDafter(),
    onSuccess: async () => {
      toast.success("تم فصل حساب Dafter وإزالة الرموز المحلية");
      await queryClient.invalidateQueries({ queryKey: connectionQueryKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const revoke = useMutation({
    mutationFn: (grantId: string) => revokeGrantedOAuthApp({ data: { grantId } }),
    onSuccess: async () => {
      toast.success("تم إلغاء التفويض");
      await queryClient.invalidateQueries({ queryKey: grantsQueryKey });
    },
    onError: (error) => toast.error(error.message),
  });
  const current = connection.data?.connection;
  const isConnected =
    current?.status === "connected" &&
    (!current.expires_at || Date.parse(current.expires_at) > Date.now());
  const needsOrderScope = isConnected && !hasDafterOrderWriteScope(current?.scopes);

  return (
    <div dir="rtl" className="space-y-4">
      <PageHeader title="التكاملات الشخصية" />
      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Link2 className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-bold">Dafter — دفتر</h2>
              {isConnected && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-xs font-medium text-emerald-700">
                  <CircleCheck className="size-3.5" />
                  متصل
                </span>
              )}

              {current?.status === "expired" && (
                <span className="rounded-full bg-amber-500/10 px-2 py-1 text-xs text-amber-700">
                  انتهت الصلاحية
                </span>
              )}
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              بعد موافقتك على ربط الحساب، تُرسل تغييرات الطلبات تلقائيًا عند حفظها.
            </p>
            {current && current.status !== "revoked" && (
              <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                <p>
                  الحساب المرتبط:{" "}
                  <span className="font-medium text-foreground">
                    {current.remote_account_label || "حساب Dafter"}
                  </span>
                </p>
                <p>تاريخ الربط: {dateLabel(current.created_at)}</p>
              </div>
            )}
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:w-auto">
            {isConnected && !needsOrderScope ? (
              <Button
                variant="outline"
                disabled={disconnect.isPending}
                onClick={() => {
                  if (window.confirm("هل تريد فصل حساب دافر وإيقاف المزامنة لهذا الربط؟"))
                    disconnect.mutate();
                }}
              >
                <Unlink className="ms-2 size-4" />
                {disconnect.isPending ? "جارٍ الفصل…" : "فصل الحساب"}
              </Button>
            ) : (
              <Button
                disabled={!connection.data?.configured || start.isPending}
                onClick={() => start.mutate()}
              >
                <Link2 className="ms-2 size-4" />
                {start.isPending
                  ? "جارٍ الاتصال…"
                  : current?.status === "expired"
                    ? "إعادة ربط حساب Dafter"
                    : "اتصال بحسابي في Dafter"}
              </Button>
            )}
          </div>
        </div>
        {connection.isLoading && (
          <div className="mt-3">
            <LoadingState rows={1} />
          </div>
        )}
        {connection.error && (
          <div className="mt-3">
            <ErrorState error={connection.error} />
          </div>
        )}
        {connection.data && !connection.data.configured && (
          <p className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-800">
            الاتصال بين التطبيقين غير مجهز بعد. لا تحتاج لإدخال مفاتيح أو عناوين هنا؛ يلزم تجهيز
            الربط أولًا.
          </p>
        )}
        {needsOrderScope && (
          <p className="mt-3 text-sm text-destructive">
            أعد ربط الحساب للموافقة على إرسال الطلبات؛ الاتصال الحالي لا يسمح بذلك.
          </p>
        )}
        {current?.status === "expired" && (
          <p className="mt-3 text-sm text-amber-800">
            انتهت صلاحية اتصال الحساب؛ أعد ربط دافر لاستعادة المزامنة.
          </p>
        )}
        {deliverySetup.data?.connectionMismatch && (
          <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-800">
            ربط المساحة نشط، لكن اتصال Dafter الفعلي غير متصل.
          </p>
        )}
        {deliverySetup.data?.outboxSummary && (
          <p className="mt-3 text-xs text-muted-foreground">
            المعلّق: {deliverySetup.data.outboxSummary.pending} · الفاشل:{" "}
            {deliverySetup.data.outboxSummary.failed} · المحجور:{" "}
            {deliverySetup.data.outboxSummary.dead_letter} · آخر إرسال:{" "}
            {dateLabel(deliverySetup.data.outboxSummary.lastSentAt)} · آخر تحديث وارد:{" "}
            {dateLabel(deliverySetup.data.outboxSummary.lastInboundAt)}
          </p>
        )}
      </section>

      <DafterDeliveryCatalog />
      <DafterProductMappings />
      {workspace && <DafterIntegrationAudit workspaceId={workspace.id} />}

      <section className="rounded-xl border bg-card p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2">
          <ShieldCheck className="size-5 text-primary" />
          <h2 className="font-bold">التطبيقات التي منحتها صلاحية</h2>
        </div>
        <p className="mb-4 text-sm text-muted-foreground">
          يمكنك إلغاء أي تفويض صادر لتطبيق في أي وقت. التطبيق لا يستطيع الوصول إلا إلى بيانات ملفك
          الشخصي ضمن النطاق الممنوح.
        </p>
        {grants.isLoading ? (
          <LoadingState rows={2} />
        ) : grants.error ? (
          <ErrorState error={grants.error} />
        ) : grants.data?.length ? (
          <div className="space-y-2">
            {grants.data.map(
              (grant: {
                id: string;
                client_name: string;
                scopes: string[];
                created_at: string;
                active: boolean;
                expires_at: string;
                revoked_at: string | null;
              }) => (
                <div
                  key={grant.id}
                  className="flex flex-col gap-3 rounded-lg border p-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{grant.client_name}</p>
                    <p className="text-xs text-muted-foreground">
                      {grant.scopes.join(", ")} · مُنح في {dateLabel(grant.created_at)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {grant.active
                        ? `ينتهي في ${dateLabel(grant.expires_at)}`
                        : grant.revoked_at
                          ? "ملغى"
                          : "منتهي"}
                    </p>
                  </div>
                  {grant.active && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={revoke.isPending}
                      onClick={() => revoke.mutate(grant.id)}
                    >
                      إلغاء التفويض
                    </Button>
                  )}
                </div>
              ),
            )}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            لا توجد تطبيقات مفوضة حالياً.
          </p>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        الربط يشمل بيانات الحساب ومناطق التوصيل وإرسال الطلبات ضمن الصلاحيات التي وافقت عليها، ولا
        يسمح بقراءة المحادثات.
      </p>
    </div>
  );
}
