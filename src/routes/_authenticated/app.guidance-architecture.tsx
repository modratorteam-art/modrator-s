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
    <div dir="rtl" className="min-w-0 max-w-full space-y-5 overflow-x-hidden">
      <PageHeader
        title="معمارية إنشاء بطاقات التوجيه"
        subtitle="مرآة تنفيذية للمسار الفعلي: المصدر المشترك نفسه يعرّف الكود وتعليمات AI والحقول التي تعرضها هذه الصفحة."
      />
      <div className="space-y-4">
        {GUIDANCE_ARCHITECTURE_STEPS.map((step) => (
          <Card key={step.id} className="min-w-0 border border-border/70">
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
              <ArchitectureInputs fields={step.inputs} />
              <ArchitectureList title="المخرجات الفعلية" items={step.outputs} />
              {step.aiInstructions ? (
                <div className="lg:col-span-2">
                  <h3 className="mb-2 text-sm font-bold">تعليمات الـ AI الفعلية</h3>
                  <pre className="max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg border bg-muted/30 p-3 text-xs leading-6 text-muted-foreground">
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
      <Card className="min-w-0 p-4 sm:p-5">
        <h2 className="font-display text-lg font-bold">ما الذي تتكوّن منه بطاقة التوجيه؟</h2>
        <p className="mt-2 text-sm leading-7 text-muted-foreground">
          هذه هي المعلومات التي يحتاجها النظام لبناء بطاقة مفهومة وقابلة للتنفيذ، مكتوبة بلغة
          المستخدم وليست بلغة البرمجة.
        </p>
        <div className="mt-4 grid min-w-0 gap-2 sm:grid-cols-2">
          {(GUIDANCE_ARCHITECTURE_STEPS.at(2)?.inputs.slice(2) ?? []).map((field) => (
            <div key={field.name} className="min-w-0 rounded-lg border bg-background p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold">{humanInputLabel(field.name)}</h3>
                <Badge variant="outline">{field.required ? "مطلوبة" : "اختيارية"}</Badge>
              </div>
              <p className="mt-2 break-words text-sm leading-6 text-muted-foreground">
                {humanInputDescription(field)}
              </p>
            </div>
          ))}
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
      <ul dir={mono ? "ltr" : "rtl"} className="space-y-2">
        {items.map((item) => (
          <li
            key={item}
            className={`max-w-full whitespace-pre-wrap break-words [overflow-wrap:anywhere] rounded-lg border bg-background p-3 text-xs leading-6 ${mono ? "font-mono text-left" : ""}`}
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ArchitectureInputs({
  fields,
}: {
  fields: readonly { name: string; description: string; required: boolean }[];
}) {
  return (
    <div className="min-w-0">
      <h3 className="mb-2 text-sm font-bold">المدخلات</h3>
      <div className="space-y-2">
        {fields.map((field) => (
          <div key={field.name} className="min-w-0 rounded-lg border bg-background p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-bold">{humanInputLabel(field.name)}</h4>
              <Badge variant="outline">{field.required ? "مطلوبة" : "اختيارية"}</Badge>
            </div>
            <p className="mt-1 break-words text-xs leading-6 text-muted-foreground">
              {humanInputDescription(field)}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

const inputLabels: Record<string, string> = {
  workspaceId: "مساحة العمل الحالية",
  "scope.workspace_id": "مساحة العمل الخاصة بالتحليل",
  "scope.system": "سياق النظام",
  sourceText: "النص الذي أدخله المدير",
  "context.userId": "المستخدم الحالي",
  "context.supabase": "الاتصال الآمن بقاعدة البيانات",
  key: "معرّف عملية الإنشاء",
  provider: "مزود الذكاء الاصطناعي الحالي",
  "result.text": "نتيجة تحليل الذكاء الاصطناعي",
  cards: "البطاقات المستخرجة من النص",
  title: "عنوان البطاقة",
  card_type: "نوع القاعدة أو المعلومة",
  scope: "الموقف الذي تنطبق فيه البطاقة",
  activation: "متى تظهر البطاقة؟",
  content: "التوجيه الذي ستطبقه البطاقة",
  active: "حالة البطاقة",
  priority: "أهمية البطاقة عند التعارض",
  target_capability: "المسار الذي سينفذ البطاقة",
  section: "القسم الاختياري",
  source_reference: "مصدر المعلومة",
  GUIDANCE_CAPABILITIES: "قائمة المسارات التي يسمح بها النظام",
  guidanceCardInputSchema: "قواعد التحقق من البطاقة",
  workspace_id: "مساحة العمل المالكة للبطاقة",
  product_id: "المنتج المرتبط — إن وجد",
  "auth.uid()": "هوية المستخدم وصلاحياته",
  "normalized cards": "البطاقات بعد التحقق منها",
  intent: "نية العميل في الرسالة",
  message: "رسالة العميل وسياقها",
  "active guidance_cards": "البطاقات النشطة في نفس مساحة العمل",
};

function humanInputLabel(name: string) {
  return inputLabels[name] ?? "بيانات هذه المرحلة";
}

function humanInputDescription(field: { name: string; description: string }) {
  const descriptions: Record<string, string> = {
    workspaceId:
      "المساحة التي ينتمي إليها المستخدم والبطاقات، حتى لا تختلط بيانات العملاء بين المساحات.",
    sourceText:
      "التعليمات أو المعلومات التي يكتبها المدير باللغة الطبيعية ليحوّلها النظام إلى بطاقات.",
    "context.userId": "حساب المدير الذي أنشأ العملية، ويُستخدم لتطبيق الصلاحيات والتتبع.",
    "context.supabase": "اتصال داخلي آمن يحفظ النص والبطاقات في قاعدة البيانات.",
    provider: "الخدمة والنموذج المتاحان حاليًا لتحليل النص، مع تسجيل تكلفة الاستخدام.",
    cards: "كل معلومة أو قاعدة مستقلة تظهر كبطاقة منفصلة يمكن تعديلها وحدها.",
    title: "اسم قصير يساعد المدير على تمييز البطاقة ومراجعتها لاحقًا.",
    card_type: "هل البطاقة معلومة مشروطة، قاعدة سلوكية، أم إحالة آمنة.",
    scope: "هل تنطبق على كل المحادثات، منتج، شحن، أو اعتراض من العميل.",
    activation: "الظروف التي تجعل البطاقة مناسبة، مثل نية العميل أو نوع الموقف أو المنتج.",
    content: "النص العملي الذي سيستخدمه محرك الرد عند انطباق شروط البطاقة.",
    active: "هل البطاقة تعمل الآن أم محفوظة مؤقتًا دون تطبيق.",
    priority: "رقم يساعد النظام على اختيار التوجيه الأهم عندما تنطبق أكثر من بطاقة.",
    target_capability: "المسار التنفيذي المسموح للبطاقة، وليس قدرة جديدة ينشئها الذكاء الاصطناعي.",
    product_id: "يُستخدم فقط عند اختيار منتج حقيقي موجود داخل مساحة العمل الحالية.",
    section: "تصنيف اختياري يساعد على تنظيم البطاقات داخل الإدارة.",
    source_reference: "رابط أو ملاحظة تساعد على معرفة مصدر التوجيه.",
    intent: "النية التي فهمها محرك الرد من رسالة العميل، مثل شراء أو شكوى أو سؤال عن الشحن.",
    message: "النص الذي يساعد النظام على فهم السياق، وليس مجرد مطابقة كلمة منفردة.",
    "active guidance_cards": "البطاقات المفعلة التي تنتمي إلى مساحة العمل الحالية.",
  };
  return descriptions[field.name] ?? field.description.replaceAll(/`/g, "");
}
