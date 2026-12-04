/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useScope } from "@/lib/scope";
import { guidanceCapabilitiesQuery } from "@/lib/guidance";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/guidance-architecture")({
  head: () => ({
    meta: [
      { title: "معمارية إنشاء بطاقات التوجيه — Modrator" },
      { name: "description", content: "مراحل إنشاء بطاقات التوجيه وقدرات المسارات المدعومة" },
    ],
  }),
  component: GuidanceArchitecturePage,
});

const stages = [
  ["1", "الاستقبال", "حفظ النص الأصلي في guidance_prompts مع عزل مساحة العمل."],
  ["2", "التحليل", "تحليل النص باللغة الطبيعية عبر مزود AI الحالي مع الفوترة الحالية."],
  ["3", "التفكيك الذري", "تحويل كل معلومة أو قاعدة مستقلة إلى بطاقة منفصلة."],
  ["4", "التصنيف والقدرات", "اختيار النوع والنطاق والمسار من Capability Registry المدعوم فقط."],
  ["5", "التحقق", "رفض المخرجات غير الصالحة وتصحيح المسار إلى capability مدعومة عند الإمكان."],
  ["6", "الحفظ", "حفظ كل بطاقة كسجل مستقل مع RLS وفهارس workspace."],
  ["7", "التطبيق", "مطابقة البطاقات مع intent والسياق والمنتج والأولوية داخل محرك الرد."],
];
function GuidanceArchitecturePage() {
  const scope = useScope();
  const q = useQuery(guidanceCapabilitiesQuery(scope));
  return (
    <div dir="rtl" className="space-y-5">
      <PageHeader
        title="معمارية إنشاء بطاقات التوجيه"
        subtitle="هذه الصفحة منفصلة عن معمارية الرد على العملاء وتعرض المسار الفعلي المستخدم لإنشاء البطاقات."
      />
      <div className="grid gap-3 md:grid-cols-2">
        {stages.map(([n, title, text]) => (
          <Card key={n} className="p-4">
            <div className="flex items-center gap-3">
              <span className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                {n}
              </span>
              <h2 className="font-display font-bold">{title}</h2>
            </div>
            <p className="mt-3 text-sm leading-7 text-muted-foreground">{text}</p>
          </Card>
        ))}
      </div>
      <Card className="p-4">
        <h2 className="font-display text-lg font-bold">نقاط الفشل والحماية</h2>
        <ul className="mt-3 list-inside list-disc space-y-2 text-sm leading-7 text-muted-foreground">
          <li>مخرجات AI غير الصالحة تُرفض قبل الحفظ.</li>
          <li>لا يمكن إسناد بطاقة إلى مرحلة غير موجودة في سجل القدرات.</li>
          <li>بطاقة routing_override لا تنفذ إلا الإحالة الآمنة الحالية.</li>
          <li>
            تبقى autoReplyGate وidempotency وClaims Verification ضوابط نهائية لا تتجاوزها البطاقات.
          </li>
        </ul>
      </Card>
      <Card className="p-4">
        <h2 className="font-display text-lg font-bold">سجل القدرات الفعلي</h2>
        <div className="mt-3 grid gap-2 md:grid-cols-3">
          {(q.data ?? []).map((c: any) => (
            <div key={c.id} className="rounded-lg border p-3 text-sm">
              <div className="flex items-center justify-between">
                <b>{c.id}</b>
                <Badge variant="outline">{c.stage}</Badge>
              </div>
              <p className="mt-2 text-muted-foreground">{c.responsibility}</p>
              <p className="mt-2 text-xs">التأثير: {c.effect}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
