import { supabase } from "@/integrations/supabase/client";
import type { Scope } from "@/lib/scope";

export const DATA_TRANSFER_SECTIONS = [
  { key: "ours", label: "عناصر خاصة بنا", count: 23 },
  { key: "non_matching", label: "عناصر يعرفها التطبيق الآخر ولا يشترط التطابق", count: 18 },
  { key: "exact_match", label: "عناصر التطابق الكامل", count: 25 },
  { key: "catalog", label: "كتالوج كيانات النقل وحقول كل كيان", count: 2 },
] as const;

export const DATA_TRANSFER_STATUSES = [
  {
    value: "complete_ready_for_testing",
    label: "مكتمل وجاهز للاختبار",
    className: "border-blue-300 bg-blue-50 text-blue-700",
  },
  {
    value: "tested_ready_for_work",
    label: "مختبر وجاهز للعمل",
    className: "border-emerald-300 bg-emerald-50 text-emerald-700",
  },
  { value: "incomplete", label: "ناقص", className: "border-amber-300 bg-amber-50 text-amber-700" },
  { value: "errors", label: "بها أخطاء", className: "border-red-300 bg-red-50 text-red-700" },
  {
    value: "external_information_needed",
    label: "يحتاج معلومات خارجية",
    className: "border-sky-300 bg-sky-50 text-sky-700",
  },
] as const;

export type DataTransferItem = {
  id: string;
  workspace_id: string;
  section: string;
  item_number: number;
  title: string;
  ours: string;
  other: string;
  external_requirements: string;
  other_app_requests: string;
  status: (typeof DATA_TRANSFER_STATUSES)[number]["value"] | null;
  updated_at: string;
};

export const dataTransferItemsQuery = (scope: Scope) => ({
  queryKey: ["data-transfer-reference", scope.workspaceId],
  queryFn: async () => {
    const { data, error } = await (supabase as any)
      .from("data_transfer_reference_items")
      .select(
        "id,workspace_id,section,item_number,title,ours,other,external_requirements,other_app_requests,status,updated_at",
      )
      .eq("workspace_id", scope.workspaceId)
      .order("section")
      .order("item_number");
    if (error) throw error;
    return (data ?? []) as DataTransferItem[];
  },
});

export async function updateDataTransferItem(
  id: string,
  patch: Partial<Pick<DataTransferItem, "ours" | "other" | "external_requirements" | "other_app_requests" | "status">>,
) {
  const { error } = await (supabase as any)
    .from("data_transfer_reference_items")
    .update(patch)
    .eq("id", id);
  if (error) throw error;
}
