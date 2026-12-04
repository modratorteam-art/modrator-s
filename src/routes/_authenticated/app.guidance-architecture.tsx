import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useScope } from "@/lib/scope";
import { guidanceCapabilitiesQuery } from "@/lib/guidance";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { PageHeader } from "@/components/app/states";
import { GUIDANCE_ARCHITECTURE_STEPS } from "@/core/guidance/architecture";
import { ChevronDown } from "lucide-react";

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
    <div dir="rtl" className="w-full min-w-0 max-w-full space-y-4">
      <PageHeader
        title="معمارية إنشاء بطاقات التوجيه"
        subtitle="تعرّف على كيفية تحويل تعليمات متجرك إلى توجيهات تساعد فريقك في الرد على العملاء."
      />
      <div className="space-y-4">
        {GUIDANCE_ARCHITECTURE_STEPS.map((step) => (
          <Card
            key={step.id}
            className="w-full min-w-0 overflow-hidden rounded-xl border border-border/70"
          >
            <div className="border-b bg-muted/20 p-3 sm:p-5">
              <div className="flex items-start gap-3">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
                  {step.number}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="min-w-0 break-words font-display text-lg font-bold [overflow-wrap:anywhere]">
                      {step.name}
                    </h2>
                    {step.aiInstructions ? <Badge>تحليل ذكي</Badge> : null}
                  </div>
                  <p className="mt-2 text-sm leading-7 text-muted-foreground">{step.philosophy}</p>
                </div>
              </div>
            </div>
            <div className="grid w-full min-w-0 gap-3 p-3 sm:p-5 lg:grid-cols-2">
              <BusinessInputs fields={step.businessInputs} />
              <ArchitectureList title="ما الذي ينجزه النظام؟" items={step.businessOutputs} />
              <Collapsible className="min-w-0 lg:col-span-2">
                <CollapsibleTrigger className="flex w-full min-w-0 items-center justify-between gap-3 rounded-lg border bg-muted/20 p-3 text-right text-sm font-semibold hover:bg-muted/40">
                  <span className="min-w-0 flex-1">تفاصيل تقنية للمطورين والمراجعة الهندسية</span>
                  <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-3 min-w-0 space-y-4">
                  <ArchitectureInputs fields={step.inputs} />
                  <ArchitectureList title="المخرجات التقنية" items={step.outputs} />
                  {step.aiInstructions ? (
                    <div className="min-w-0">
                      <h3 className="mb-2 text-sm font-bold">تعليمات التحليل الآلي</h3>
                      <pre
                        dir="ltr"
                        className="w-full min-w-0 max-w-full whitespace-pre-wrap break-all [overflow-wrap:anywhere] rounded-lg border bg-muted/30 p-3 text-left text-xs leading-6 text-muted-foreground"
                      >
                        {step.aiInstructions}
                      </pre>
                    </div>
                  ) : null}
                  <ArchitectureList title="مسارات التنفيذ البرمجية" items={step.codePaths} mono />
                  {step.databasePaths ? (
                    <ArchitectureList
                      title="مواضع التنفيذ في قاعدة البيانات"
                      items={step.databasePaths}
                      mono
                    />
                  ) : null}
                </CollapsibleContent>
              </Collapsible>
            </div>
          </Card>
        ))}
      </div>
      <Card className="w-full min-w-0 overflow-hidden rounded-xl border border-border/70 p-3 sm:p-5">
        <h2 className="font-display text-base font-bold sm:text-lg">
          نقاط الأمان وضمان استقرار المتجر
        </h2>
        <ul className="mt-3 list-inside list-disc space-y-2 text-xs leading-6 text-muted-foreground sm:text-sm sm:leading-7">
          <li>
            تجاهل أي مخرجات غير منطقية أو تالفة من الذكاء الاصطناعي قبل وصولها إلى قاعدة البيانات.
          </li>
          <li>منع حفظ أي بطاقة لا تنتمي إلى مسارات العمل المعتمدة داخل المتجر.</li>
          <li>بطاقات التحويل لا تنفذ إلا الإحالة الآمنة المعتمدة إلى الموظف البشري.</li>
          <li>
            بوابة الإرسال، ومنع تكرار حفظ البطاقة، والتحقق من مطابقة الأسعار والوعود للكتالوج ضوابط
            حتمية لا تتجاوزها أي بطاقة توجيه.
          </li>
        </ul>
      </Card>
      <Card className="w-full min-w-0 overflow-hidden rounded-xl border border-border/70 p-3 sm:p-5">
        <h2 className="font-display text-lg font-bold">المهام التي يستطيع النظام تنفيذها</h2>
        <div className="mt-3 grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {(q.data ?? []).map((c) => (
            <div key={c.id} className="w-full min-w-0 rounded-lg border p-2.5 text-sm sm:p-3">
              <p className="break-words [overflow-wrap:anywhere] font-semibold text-muted-foreground">
                {c.responsibility}
              </p>
              <p className="mt-2 text-xs">المهمة: {capabilityEffectLabel(c.effect)}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

function capabilityEffectLabel(effect: "facts" | "behavior" | "safe_routing") {
  const labels = {
    facts: "إضافة معلومات موثوقة إلى الرد",
    behavior: "توجيه طريقة صياغة الرد",
    safe_routing: "إحالة الحالة إلى موظف بأمان",
  };
  return labels[effect];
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
    <div className="w-full min-w-0">
      <h3 className="mb-2 text-sm font-bold">{title}</h3>
      <ul className="w-full min-w-0 space-y-2">
        {items.map((item) => (
          <li
            key={item}
            dir={mono ? "ltr" : "rtl"}
            className={`w-full min-w-0 max-w-full whitespace-pre-wrap break-all [overflow-wrap:anywhere] rounded-lg border bg-background p-3 text-xs leading-6 ${mono ? "font-mono text-left" : ""}`}
          >
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BusinessInputs({ fields }: { fields: readonly { label: string; description: string }[] }) {
  return (
    <div className="w-full min-w-0">
      <h3 className="mb-2 text-sm font-bold">ما الذي يحتاجه النظام؟</h3>
      <ul className="w-full min-w-0 space-y-2">
        {fields.map((field) => (
          <li
            key={field.label}
            className="w-full min-w-0 rounded-lg border bg-background p-3 text-xs leading-6"
          >
            <p className="break-words font-semibold [overflow-wrap:anywhere]">{field.label}</p>
            <p className="mt-1 break-words text-muted-foreground [overflow-wrap:anywhere]">
              {field.description}
            </p>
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
          <div
            key={field.name}
            className="w-full min-w-0 rounded-lg border bg-background p-2.5 sm:p-3"
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <h4 className="min-w-0 flex-1 break-words font-bold [overflow-wrap:anywhere]">
                {humanInputLabel(field.name)}
              </h4>
              <Badge className="shrink-0" variant="outline">
                {field.required ? "مطلوبة" : "اختيارية"}
              </Badge>
            </div>
            <p className="mt-1 break-words text-xs leading-6 text-muted-foreground [overflow-wrap:anywhere]">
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
