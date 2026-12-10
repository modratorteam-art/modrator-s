import { createFileRoute } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, ChevronDown, Database, Save } from "lucide-react";
import { useScope } from "@/lib/scope";
import {
  DATA_TRANSFER_SECTIONS,
  DATA_TRANSFER_STATUSES,
  dataTransferItemsQuery,
  updateDataTransferItem,
  type DataTransferItem,
} from "@/lib/data-transfer-reference";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/data-transfer-reference")({
  head: () => ({
    meta: [
      { title: "مرجعية نقل البيانات — Modrator" },
      { name: "description", content: "المصفوفة المرجعية الفعلية لنقل البيانات والتكامل" },
    ],
  }),
  component: DataTransferReferencePage,
});

function DataTransferReferencePage() {
  const scope = useScope();
  const queryClient = useQueryClient();
  const query = useQuery(dataTransferItemsQuery(scope));
  const [open, setOpen] = useState<string | null>(null);
  const canEdit = scope.role === "owner" || scope.role === "admin";
  const save = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<DataTransferItem> }) =>
      updateDataTransferItem(id, patch),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["data-transfer-reference", scope.workspaceId],
      });
      toast.success("تم الحفظ");
    },
    onError: (e: Error) => toast.error(`تعذر الحفظ: ${e.message}`),
  });
  const items = query.data ?? [];
  const counts = useMemo(
    () => ({ text: items.length * 3, statuses: items.length, fields: items.length * 4 }),
    [items.length],
  );
  if (query.isLoading) return <LoadingState rows={6} />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  return (
    <div dir="rtl" className="space-y-5">
      <PageHeader
        title="مرجعية نقل البيانات"
        subtitle="توثيق الواقع البرمجي الفعلي لنظام نقل البيانات والتكامل دون افتراضات."
      />
      <Card className="grid grid-cols-2 gap-3 border-primary/20 bg-primary/[0.03] p-4 text-center sm:grid-cols-4">
        <Stat value={items.length} label="عنصراً" />
        <Stat value={counts.text} label="خانة توثيق" />
        <Stat value={counts.statuses} label="حالة تقييم" />
        <Stat value={counts.fields} label="إجمالي الحقول" />
      </Card>
      {!canEdit && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          الاطلاع متاح، والتعديل محفوظ للمالك والمدير فقط.
        </p>
      )}
      {DATA_TRANSFER_SECTIONS.map((section) => {
        const sectionItems = items.filter((item) => item.section === section.key);
        return (
          <section key={section.key} className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold">{section.label}</h2>
                <p className="text-xs text-muted-foreground">
                  {sectionItems.length} من {section.count} عناصر
                </p>
              </div>
              <Badge variant="secondary">
                {sectionItems.filter((x) => x.status).length}/{section.count} حالات
              </Badge>
            </div>
            <div className="space-y-2">
              {sectionItems.map((item) => (
                <ReferenceCard
                  key={item.id}
                  item={item}
                  isOpen={open === `${item.section}-${item.item_number}`}
                  canEdit={canEdit}
                  onToggle={() =>
                    setOpen(
                      open === `${item.section}-${item.item_number}` ? null : item.item_number,
                    )
                  }
                  onSave={(patch) => save.mutate({ id: item.id, patch })}
                  saving={save.isPending}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <strong className="block text-2xl font-extrabold text-primary">{value}</strong>
      <span className="text-xs text-muted-foreground">{label}</span>
    </div>
  );
}
function ReferenceCard({
  item,
  isOpen,
  canEdit,
  onToggle,
  onSave,
  saving,
}: {
  item: DataTransferItem;
  isOpen: boolean;
  canEdit: boolean;
  onToggle: () => void;
  onSave: (patch: Partial<DataTransferItem>) => void;
  saving: boolean;
}) {
  const status = DATA_TRANSFER_STATUSES.find((x) => x.value === item.status);
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex min-h-16 items-center gap-2 p-3">
        <button
          type="button"
          onClick={onToggle}
          className="flex min-w-0 flex-1 items-center gap-2 text-right"
        >
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-sm font-bold text-primary">
            {item.item_number}
          </span>
          <span className="min-w-0 flex-1 truncate font-semibold">{item.title}</span>
          {status ? (
            <span
              className={`shrink-0 rounded-full border px-2 py-1 text-[11px] font-medium ${status.className}`}
            >
              {status.label}
            </span>
          ) : (
            <span className="shrink-0 rounded-full border px-2 py-1 text-[11px] text-muted-foreground">
              غير محددة
            </span>
          )}
          <ChevronDown
            className={`size-4 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`}
          />
        </button>
        {canEdit && (
          <select
            aria-label={`حالة العنصر ${item.item_number}`}
            value={item.status ?? ""}
            onChange={(e) =>
              onSave({ status: (e.target.value || null) as DataTransferItem["status"] })
            }
            className="h-8 max-w-32 rounded-md border bg-background px-1 text-[11px]"
            disabled={saving}
          >
            <option value="">غير محددة</option>
            {DATA_TRANSFER_STATUSES.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        )}
      </div>
      {isOpen && (
        <div className="space-y-4 border-t bg-muted/20 p-4">
          <ReferenceField
            label="تطبيقنا"
            value={item.ours}
            disabled={!canEdit}
            onSave={(value) => onSave({ ours: value })}
          />
          <ReferenceField
            label="تطبيق الطرف الثاني"
            value={item.other}
            disabled={!canEdit}
            onSave={(value) => onSave({ other: value })}
          />
          <ReferenceField
            label="نحتاج معلومات من الخارج"
            value={item.external_requirements}
            disabled={!canEdit}
            onSave={(value) => onSave({ external_requirements: value })}
          />
        </div>
      )}
    </Card>
  );
}
function ReferenceField({
  label,
  value,
  disabled,
  onSave,
}: {
  label: string;
  value: string;
  disabled: boolean;
  onSave: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const dirty = draft !== value;
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <Textarea
        value={draft}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (dirty) onSave(draft);
        }}
        className="min-h-24 bg-background"
        placeholder="اكتب ما تؤكده الأدلة فقط…"
      />
      {dirty && !disabled && (
        <span className="flex items-center gap-1 text-xs text-muted-foreground">
          <Save className="size-3" />
          سيُحفظ عند مغادرة الخانة
        </span>
      )}
    </label>
  );
}
