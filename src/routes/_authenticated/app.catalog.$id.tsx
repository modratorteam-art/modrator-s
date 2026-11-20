import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { catalogItemQuery, useSaveItem } from "@/lib/catalog";
import { SYSTEMS } from "@/lib/systems";
import { ITEM_STATUS } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingState, ErrorState, EmptyState, Confirm } from "@/components/app/states";
import { ItemFormDialog } from "@/components/app/item-form";
import { Section, VariantsSection, AuditSection, LearningSection, ItemFieldsSection, KnowledgeSection } from "@/components/app/item-sections";

export const Route = createFileRoute("/_authenticated/app/catalog/$id")({
  head: () => ({
    meta: [
      { title: "تفاصيل المنتج / الخدمة — Modrator" },
      { name: "description", content: "معلومات المنتج أو الخدمة والأسعار والتعلم من الردود اليدوية" },
      { property: "og:title", content: "تفاصيل المنتج / الخدمة — Modrator" },
      { property: "og:description", content: "معلومات المنتج أو الخدمة والأسعار والتعلم من الردود اليدوية" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ItemPage,
});

function ItemPage() {
  const { id } = Route.useParams();
  const s = useScope();
  const t = SYSTEMS[s.system].terms;
  const { data, isLoading, error, refetch } = useQuery(catalogItemQuery(s, id));
  const save = useSaveItem(s);
  if (isLoading) return <LoadingState />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  const item = data.item;
  if (!item) return <EmptyState title={`هذا ${t.item} غير موجود في هذا النظام`} action={<Link to="/app/catalog" className="text-link">العودة</Link>} />;
  const archived = item.status === "archived";

  return (
    <div className="space-y-4">
      <Link to="/app/catalog" className="text-sm text-link">← {t.items}</Link>
      <Section n={1} title={`نموذج ${t.item}`}>
        {item.image_url && <img src={item.image_url} alt={item.name} className="h-40 w-full rounded-lg object-cover" />}
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-bold">{item.name}</h1>
          <Badge variant={item.status === "active" ? "default" : "secondary"}>{ITEM_STATUS[item.status]}</Badge>
        </div>
        {item.summary && <p className="text-sm">{item.summary}</p>}
        <p className="whitespace-pre-wrap text-sm text-muted-foreground">{item.description || "لا يوجد وصف."}</p>
        <div className="flex gap-2">
          <ItemFormDialog item={item} trigger={<Button size="sm" variant="outline">تعديل</Button>} onSaved={() => refetch()} />
          <Confirm
            trigger={<Button size="sm" variant="outline">{archived ? "إلغاء الأرشفة" : "أرشفة"}</Button>}
            title={archived ? "إلغاء الأرشفة؟" : `أرشفة ${t.item}؟`}
            description={archived ? "سيعود كمسودة." : "لن يظهر في القائمة الافتراضية."}
            onConfirm={() => save.mutate({ id, input: { name: item.name, status: archived ? "draft" : "archived" } },
              { onSuccess: () => { toast.success("تم تحديث الحالة"); refetch(); }, onError: (e) => toast.error(`فشل: ${e.message}`) })}
          />
        </div>
        <ItemFieldsSection item={item} />
      </Section>
      <Section n={2} title="الأسئلة الشائعة"><KnowledgeSection itemId={id} kind="faq" entries={data.knowledge ?? []} placeholder="السؤال (مثال: هل يوجد ضمان؟)" /></Section>
      <Section n={3} title="المتغيرات"><VariantsSection item={item} variants={data.variants ?? []} /></Section>
      <Section n={4} title="سجل التعديلات"><AuditSection itemId={id} /></Section>
      <Section n={5} title="التعلم الذاتي"><LearningSection itemId={id} /></Section>
    </div>
  );
}
