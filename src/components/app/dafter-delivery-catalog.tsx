import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { accountQuery } from "@/lib/account";
import {
  activateDafterDeliveryWorkspaceInstallation,
  createDafterDeliveryWorkspaceInstallation,
  getDafterDeliveryWorkspaceSetup,
  mapDafterDeliveryZone,
  startDafterConnection,
  syncDafterDeliveryCatalog,
} from "@/lib/dafter-client.functions";

const setupQueryKey = (workspaceId: string) =>
  ["personal-integrations", "dafter-delivery", workspaceId] as const;

export function DafterDeliveryCatalog() {
  const queryClient = useQueryClient();
  const [copying, setCopying] = useState(false);
  const account = useQuery(accountQuery);
  const workspace = account.data?.activeWorkspace ?? null;
  const setup = useQuery({
    queryKey: setupQueryKey(workspace?.id ?? "none"),
    queryFn: () => getDafterDeliveryWorkspaceSetup({ data: { workspaceId: workspace!.id } }),
    enabled: !!workspace,
    retry: false,
  });
  const authorize = useMutation({
    mutationFn: () =>
      startDafterConnection({ data: { workspaceId: workspace!.id } }),
    onSuccess: ({ authorizeUrl }) => window.location.assign(authorizeUrl),
    onError: (error) => toast.error(error.message),
  });
  const create = useMutation({
    mutationFn: () =>
      createDafterDeliveryWorkspaceInstallation({ data: { workspaceId: workspace!.id } }),
    onSuccess: async () => {
      toast.success("أُنشئ معرّف التثبيت بحالة انتظار ربط Dafter");
      await queryClient.invalidateQueries({ queryKey: setupQueryKey(workspace!.id) });
    },
    onError: (error) => toast.error(error.message),
  });
  const activate = useMutation({
    mutationFn: () =>
      activateDafterDeliveryWorkspaceInstallation({
        data: { workspaceId: workspace!.id, confirmDafterMapping: true },
      }),
    onSuccess: async () => {
      toast.success("تم تفعيل ربط هذه المساحة؛ بوابة Webhook تظل مغلقة حتى تفعيل إعداد الخادم");
      await queryClient.invalidateQueries({ queryKey: setupQueryKey(workspace!.id) });
    },
    onError: (error) => toast.error(error.message),
  });
  const sync = useMutation({
    mutationFn: () => syncDafterDeliveryCatalog({ data: { workspaceId: workspace!.id } }),
    onSuccess: async (result) => {
      toast.success(
        result.complete
          ? `اكتملت المزامنة؛ طُبّقت ${result.pagesApplied} صفحة`
          : `حُفظت ${result.pagesApplied} صفحة؛ يمكن استئنافها من المؤشر ${result.nextOffset}`,
      );
      await queryClient.invalidateQueries({ queryKey: setupQueryKey(workspace!.id) });
    },
    onError: (error) => toast.error(error.message),
  });
  const mapZone = useMutation({
    mutationFn: ({
      shippingRegionId,
      deliveryZoneId,
    }: {
      shippingRegionId: string;
      deliveryZoneId: string | null;
    }) =>
      mapDafterDeliveryZone({
        data: { workspaceId: workspace!.id, shippingRegionId, deliveryZoneId },
      }),
    onSuccess: async () => {
      toast.success("حُفظ الربط الصريح بمعرّف منطقة Dafter");
      await queryClient.invalidateQueries({ queryKey: setupQueryKey(workspace!.id) });
    },
    onError: (error) => toast.error(error.message),
  });

  const canManage = workspace?.role === "owner" || workspace?.role === "admin";
  const state = setup.data;
  const installation = state?.installation as {
    id: string;
    status: "pending" | "active" | "revoked";
    created_at: string;
    initial_sync_offset: number;
    initial_sync_complete: boolean;
  } | null;
  const governorates = (state?.governorates ?? []) as Array<{
    dafter_governorate_id: string;
    name: string;
    is_active: boolean;
    version: string | number;
  }>;
  const zones = (state?.zones ?? []) as Array<{
    dafter_delivery_zone_id: string;
    dafter_governorate_id: string;
    name: string;
    is_active: boolean;
    version: string | number;
  }>;
  const shippingRegions = (state?.shippingRegions ?? []) as Array<{
    id: string;
    name: string;
    dafter_delivery_zone_id: string | null;
  }>;

  async function copyInstallationId() {
    if (!installation?.id) return;
    try {
      setCopying(true);
      await navigator.clipboard.writeText(installation.id);
      toast.success("نُسخ معرّف التثبيت");
    } catch {
      toast.error("تعذر النسخ؛ انسخ المعرّف يدويًا");
    } finally {
      setCopying(false);
    }
  }

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5" dir="rtl">
      <h2 className="font-bold">محافظات ومناطق التوصيل من Dafter</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        مصدر البيانات هو Dafter فقط. تُحفظ البيانات لكل مساحة بمعرّفات Dafter وإصداراتها؛ لا تُستنتج
        روابط ولا تُنشأ مناطق أو محافظات محلية.
      </p>
      {!workspace ? (
        <p className="mt-4 text-sm text-muted-foreground">اختر مساحة عمل لإعداد ربطها.</p>
      ) : setup.isLoading ? (
        <p className="mt-4 text-sm text-muted-foreground">جارٍ تحميل إعداد المساحة…</p>
      ) : setup.error ? (
        <p role="alert" className="mt-4 text-sm text-destructive">
          تعذر تحميل إعداد مزامنة الجغرافيا.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {!state?.connected || !state.hasDeliveryScope || !state.hasOrdersScope ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
              <p className="text-sm">
                يلزم تجديد موافقة Dafter لتشمل قراءة مناطق التوصيل وإنشاء الطلبات. سيربط التفويض
                هذه المساحة بمعرّف التثبيت نفسه.
              </p>
              <Button
                className="mt-3"
                variant="outline"
                disabled={authorize.isPending}
                onClick={() => authorize.mutate()}
              >
                {authorize.isPending ? "جارٍ التحويل…" : "تفويض/تجديد موافقة Dafter"}
              </Button>
            </div>
          ) : !installation ? (
            <div>
              <p className="text-sm">حساب Dafter المرتبط: {state.accountLabel || "حساب Dafter"}</p>
              {canManage ? (
                <Button
                  className="mt-3"
                  variant="outline"
                  disabled={create.isPending}
                  onClick={() => create.mutate()}
                >
                  {create.isPending ? "جارٍ إنشاء الربط…" : "إنشاء معرّف تثبيت لهذه المساحة"}
                </Button>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">
                  إنشاء الربط متاح لمالك المساحة أو مديرها.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3 rounded-lg border p-3">
              <p className="text-sm">
                حالة الربط:{" "}
                {installation.status === "active"
                  ? "مفعّل"
                  : installation.status === "pending"
                    ? "بانتظار ربطه في Dafter"
                    : "ملغى"}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <code dir="ltr" className="break-all rounded bg-muted p-2 text-xs">
                  {installation.id}
                </code>
                <Button size="sm" variant="outline" disabled={copying} onClick={copyInstallationId}>
                  نسخ المعرّف
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                أرسل هذا المعرّف إلى Dafter ليُضمّن في أحداث هذه المساحة. مسار الاستقبال المقترح:
                <code dir="ltr" className="ms-1">
                  /api/public/integrations/dafter/delivery-catalog-webhook
                </code>
                . لا يوجد عنوان اختبار مُعتمد بعد، والاستقبال مغلق افتراضيًا.
              </p>
              {installation.status === "pending" && canManage && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={activate.isPending}
                  onClick={() => {
                    if (
                      window.confirm(
                        "فعّل الربط فقط بعد تأكيد Dafter تسجيل هذا المعرّف للمساحة. سيظل استقبال Webhook مغلقًا إلى أن يفعّله مسؤول النشر.",
                      )
                    )
                      activate.mutate();
                  }}
                >
                  {activate.isPending ? "جارٍ التفعيل…" : "تأكيد تسجيل المعرّف لدى Dafter"}
                </Button>
              )}
              {canManage &&
                installation.status !== "revoked" &&
                state?.connected &&
                state.hasDeliveryScope &&
                state.hasOrdersScope && (
                  <div className="space-y-2">
                    <p className="text-sm">
                      {installation.initial_sync_complete
                        ? "اكتملت المزامنة الأولية."
                        : `المزامنة الأولية ${installation.initial_sync_offset > 0 ? "قابلة للاستئناف" : "لم تبدأ"} (المؤشر ${installation.initial_sync_offset}).`}
                    </p>
                    {!installation.initial_sync_complete && (
                      <Button size="sm" disabled={sync.isPending} onClick={() => sync.mutate()}>
                        {sync.isPending
                          ? "جارٍ جلب الصفحات…"
                          : installation.initial_sync_offset > 0
                            ? "استكمال المزامنة الأولية"
                            : "بدء المزامنة الأولية"}
                      </Button>
                    )}
                  </div>
                )}
            </div>
          )}
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm">
            استقبال Webhook يبقى مغلقاً افتراضياً. لن تبدأ المزامنة قبل ضبط عنوان Dafter الكامل، وقد
            يرفضها Dafter حتى اعتماد تعيين المحافظات.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border p-3">
              <h3 className="font-medium">المحافظات المستلمة ({governorates.length})</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {governorates.slice(0, 20).map((item) => (
                  <li key={item.dafter_governorate_id} className="flex justify-between gap-2">
                    <span>{item.name}</span>
                    <span className="text-muted-foreground">
                      {item.is_active ? "نشطة" : "معطلة"} · v{String(item.version)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-lg border p-3">
              <h3 className="font-medium">مناطق التوصيل المستلمة ({zones.length})</h3>
              <ul className="mt-2 space-y-1 text-sm">
                {zones.slice(0, 20).map((item) => (
                  <li key={item.dafter_delivery_zone_id} className="flex justify-between gap-2">
                    <span>{item.name}</span>
                    <span className="text-muted-foreground">
                      {item.is_active ? "نشطة" : "معطلة"} · v{String(item.version)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          {canManage && (
            <div className="rounded-lg border p-3">
              <h3 className="font-medium">ربط مناطق الشحن المحلية يدوياً</h3>
              <p className="mt-1 text-xs text-muted-foreground">
                اختر منطقة Dafter صراحةً لكل منطقة محلية. لا تُنشأ أي مطابقة تلقائية من الاسم.
              </p>
              <div className="mt-3 space-y-2">
                {shippingRegions.map((region) => (
                  <label
                    key={region.id}
                    className="grid gap-1 text-sm sm:grid-cols-[1fr_2fr] sm:items-center"
                  >
                    <span>{region.name}</span>
                    <select
                      className="rounded-md border bg-background px-3 py-2"
                      value={region.dafter_delivery_zone_id ?? ""}
                      disabled={mapZone.isPending}
                      onChange={(event) =>
                        mapZone.mutate({
                          shippingRegionId: region.id,
                          deliveryZoneId: event.currentTarget.value || null,
                        })
                      }
                    >
                      <option value="">غير مربوط</option>
                      {zones
                        .filter((zone) => zone.is_active)
                        .map((zone) => (
                          <option
                            key={zone.dafter_delivery_zone_id}
                            value={zone.dafter_delivery_zone_id}
                          >
                            {zone.name} ·{" "}
                            {governorates.find(
                              (governorate) =>
                                governorate.dafter_governorate_id === zone.dafter_governorate_id,
                            )?.name ?? "محافظة Dafter"}
                          </option>
                        ))}
                    </select>
                  </label>
                ))}
                {!shippingRegions.length && (
                  <p className="text-sm text-muted-foreground">
                    لا توجد مناطق شحن محلية في مساحة العمل.
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
