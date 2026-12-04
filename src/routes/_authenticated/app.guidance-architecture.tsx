import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useScope } from "@/lib/scope";
import { guidanceCapabilitiesQuery } from "@/lib/guidance";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/app/states";
import { GUIDANCE_ARCHITECTURE_STEPS } from "@/core/guidance/architecture";

export const Route = createFileRoute("/_authenticated/app/guidance-architecture")({
  head: () => ({
    meta: [
      { title: "معمارية إنشاء بطاقات التوجيه — Modrator" },
      { name: "description", content: "مراحل إنشاء بطاقات التوجيه وقدرات المسارات المدعومة" },
    ],
  }),
  component: GuidanceArchitecturePage,
});

function GuidanceArchitecturePage() {
  const scope = useScope();
  const q = useQuery(guidanceCapabilitiesQuery(scope));
  return (
    <div dir="rtl" className="space-y-5">
      <PageHeader
        title="معمارية إنشاء بطاقات التوجيه"
        subtitle="مرآة تنفيذية للمسار الفعلي: المصدر المشترك نفسه يعرّف الكود وتعليمات AI والحقول التي تعرضها هذه الصفحة."
      />
      <div className="space-y-4">
        {GUIDANCE_ARCHITECTURE_STEPS.map((step) => (
          <Card key={step.id} className="overflow-hidden border border-border/70">
            <div className="border-b bg-muted/20 p-4 sm:p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                  {step.number}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-lg font-bold">{step.name}</h2>
                    {step.aiInstructions ? <Badge>تحتوي على AI</Badge> : null}
                  </div>
                  <p className="mt-2 text-sm leading-7 text-muted-foreground">{step.philosophy}</p>
                </div>
              </div>
            </div>
            <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-2">
              <ArchitectureList
                title="المدخلات الفعلية"
                items={step.inputs.map(
                  (field) =>
                    `${field.name} — ${field.type}${field.required ? " — مطلوب" : " — اختياري"}\n${field.description}`,
                )}
                mono
              />
              <ArchitectureList title="المخرجات الفعلية" items={step.outputs} />
              {step.aiInstructions ? (
                <div className="lg:col-span-2">
                  <h3 className="mb-2 text-sm font-bold">تعليمات الـ AI الفعلية</h3>
                  <pre className="whitespace-pre-wrap rounded-lg border bg-muted/30 p-3 text-xs leading-6 text-muted-foreground">
                    {step.aiInstructions}
                  </pre>
                </div>
              ) : null}
              <ArchitectureList title="مواضع التنفيذ في الكود" items={step.codePaths} mono />
              {step.databasePaths ? (
                <ArchitectureList
                  title="مواضع التنفيذ في قاعدة البيانات"
                  items={step.databasePaths}
                  mono
                />
              ) : null}
            </div>
          </Card>
        ))}
      </div>
      <Card className="p-4 sm:p-5">
        <h2 className="font-display text-lg font-bold">
          مخطط حقول البطاقة — مطابق لـ guidanceCardInputSchema
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[680px] text-right text-sm">
            <thead className="border-b text-muted-foreground">
              <tr>
                <th className="p-2">اسم الحقل</th>
                <th className="p-2">النوع والمدى</th>
                <th className="p-2">الحالة</th>
                <th className="p-2">المعنى</th>
              </tr>
            </thead>
            <tbody>
              {GUIDANCE_ARCHITECTURE_STEPS[2].inputs.slice(2).map((field) => (
                <tr key={field.name} className="border-b last:border-0">
                  <td className="p-2 font-mono text-xs">{field.name}</td>
                  <td className="p-2">{field.type}</td>
                  <td className="p-2">{field.required ? "مطلوب" : "اختياري"}</td>
                  <td className="p-2 text-muted-foreground">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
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
          {(q.data ?? []).map((c) => (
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

function ArchitectureList({
  title,
  items,
  mono = false,
}: {
  title: string;
  items: string[];
  mono?: boolean;
}) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-bold">{title}</h3>
      <ul className="space-y-2">
        {items.map((item) => (
          <li
            key={item}
            className={`whitespace-pre-wrap rounded-lg border bg-background p-3 text-xs leading-6 ${mono ? "font-mono" : ""}`}
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
