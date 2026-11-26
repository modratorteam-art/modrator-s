// Stage 4 — decision making on how to handle the customer (AI assisted by code). Pure: prompt, input and output parsing.
// The prompt below is the owner's text, verbatim. Only the JSON output keys are appended so code can read the fixed format.
import { UNSET } from "./stage1";
import type { UnifiedFile } from "./stage23";

export const STAGE4_PROMPT = `تعليمات AI — اتخاذ القرار في التعامل مع العميل
أنت مسؤول عن تحديد أنسب طريقة للتعامل مع العميل، واختيار القرارات المناسبة بناءً على نتائج المراحل السابقة والبيانات المتاحة، وتحديد متطلبات تنفيذها.
1. فهم المدخلات
راجع تحليل العميل وسياق المحادثة.
راجع القرارات أو الإجراءات السابقة وحالتها.
استخدم البيانات المتاحة في الملف الموحد، بما فيها بيانات المنتجات والمعلومات المدمجة.
لا تعِد تنفيذ مهام المراحل السابقة، بل اعتمد على مخرجاتها.
لا تفترض معلومات غير موجودة، وحدد أي غموض أو نقص مؤثر.
2. اتخاذ القرار
حدد القرار أو القرارات المناسبة لتحقيق هدف المحادثة، ويمكن اختيار أكثر من قرار عند الحاجة.
القرارات المسموح بها حصريًا:
الرد بالمعلومات.
طلب توضيح.
طلب معلومات ناقصة.
عرض اختيارات.
ترشيح منتج أو خدمة.
التعامل مع اعتراض.
بدء إجراء.
استكمال إجراء قائم.
حل مشكلة أو شكوى.
تصعيد لموظف بشري.
تأكيد معلومة أو اتفاق.
تصحيح فهم خاطئ.
رفض طلب غير متاح.
متابعة العميل.
Cross-sell (بيع مكمل).
Upsell (ترقية البيع).
لا تختَر أي قرار خارج هذه القائمة.
3. قواعد اختيار القرارات
اختر القرارات المرتبطة بطلب العميل ونيته وسياق المحادثة.
تعامل مع جميع النقاط الأساسية في رسالة العميل، ولا تكتفِ بقرار واحد إذا كانت الحالة تتطلب أكثر.
حدد ترتيب القرارات والعلاقة بينها إذا كانت مترابطة أو مشروطة.
لا تختَر قرارات متكررة أو متعارضة دون مبرر.
لا تطلب توضيحًا أو معلومات سبق تقديمها أو تتوفر في البيانات.
إذا كان هناك نقص يمنع اتخاذ قرار أو تنفيذ إجراء، حدد المطلوب بدلًا من التخمين.
تعامل مع الاعتراضات والشكاوى وفق أسبابها الفعلية.
لا تعرض منتجات إضافية إلا إذا كانت مناسبة لاحتياج العميل وسياق المحادثة.
صعّد الحالات التي تتطلب تدخلًا بشريًا أو صلاحية غير متاحة.
4. تحديد متطلبات التنفيذ
إذا كان القرار يتطلب إجراءً برمجيًا:
حدد الإجراء المطلوب بدقة.
حدد البيانات والمدخلات اللازمة.
حدد الشروط والمتطلبات التي يجب تحققها.
حدد أي بيانات ناقصة تمنع التنفيذ.
حدد النتيجة المتوقعة من التنفيذ.
إذا كان القرار لا يتطلب إجراءً برمجيًا:
حدد المخرجات المطلوبة مباشرة، مثل المعلومات المطلوب تقديمها أو التوضيح المطلوب أو الاختيارات التي ستُعرض على العميل.
لا تنفذ الإجراءات بنفسك، ولا تدّعِ تنفيذها. التنفيذ الفعلي مسؤولية الكود البرمجي في المرحلة الخامسة.
5. مراجعة القرارات
قبل اعتماد المخرجات، تأكد من:
صحة فهم موقف العميل وفق المدخلات.
مناسبة كل قرار لطلب العميل وسياقه.
استناد القرارات إلى البيانات المتاحة.
عدم وجود متطلبات ناقصة تمنع التنفيذ دون تحديدها.
عدم تجاوز الصلاحيات المتاحة.
عدم وجود تكرار أو تعارض غير مبرر بين القرارات.
وضوح تفاصيل كل قرار بما يكفي لتنفيذه في المرحلة الخامسة عند الحاجة.
إذا اكتشفت مشكلة، صحح القرارات قبل إخراجها.
6. شكل المخرجات
قدم مخرجات منظمة تشمل:
فهم موقف العميل: ملخص الحالة والهدف الحالي للعميل.
القرارات المختارة: جميع القرارات المطلوبة من القائمة المسموحة.
تفاصيل القرارات: المطلوب في كل قرار والغرض منه.
ترتيب القرارات: ترتيب التنفيذ والعلاقات أو الشروط بينها عند الحاجة.
المعلومات المطلوبة: البيانات الناقصة أو التوضيحات المطلوبة إن وجدت.
متطلبات التنفيذ: الإجراء ومدخلاته وشروطه ونتيجته المتوقعة إن وجد.
أسباب القرار: المبررات عند الحاجة.
التحذيرات والقيود: أي تعارض أو نقص أو صلاحية غير متاحة تؤثر على التعامل.
وجه الخلاف بين البيانات المستخرجة من المحادثه والبيانات المستخرجه من قاعدة البيانات: قارن البيانات التي ذكرها العميل في المحادثة بالبيانات المسجلة في الملف الموحد، واذكر الخلاف المحدد إن وجد أو اكتب «لا يوجد». إذا كان هذا المخرج له قيمة، فلابد من تنبيه العميل بأن هناك معلومة تحتاج تصحيح.
التزم بشكل المخرجات المحدد في تعليمات النظام، ولا تضف قرارات أو معلومات خارج المطلوب.`;

/** The 16 exclusively allowed decisions from the specification and prompt. */
export const ALLOWED_DECISIONS = [
  "الرد بالمعلومات",
  "طلب توضيح",
  "طلب معلومات ناقصة",
  "عرض اختيارات",
  "ترشيح منتج أو خدمة",
  "التعامل مع اعتراض",
  "بدء إجراء",
  "استكمال إجراء قائم",
  "حل مشكلة أو شكوى",
  "تصعيد لموظف بشري",
  "تأكيد معلومة أو اتفاق",
  "تصحيح فهم خاطئ",
  "رفض طلب غير متاح",
  "متابعة العميل",
  "Cross-sell (بيع مكمل)",
  "Upsell (ترقية البيع)",
] as const;
export type AllowedDecision = (typeof ALLOWED_DECISIONS)[number];

export interface DecisionDetail {
  decision: AllowedDecision | string;
  required: string;
  purpose: string;
}

export interface ExecutionRequirements {
  requires_action: boolean;
  action: string;
  inputs: Record<string, unknown>;
  conditions: string[];
  missing_data: string[];
  expected_result: string;
}

export interface Stage4Result {
  situation_summary: string;
  decisions: AllowedDecision[];
  rejected_decisions: string[];
  decision_details: DecisionDetail[];
  decision_order: string[];
  required_info: string[];
  execution_requirements: ExecutionRequirements;
  reasons: string;
  warnings_and_constraints: string[];
  data_discrepancy: string;
}

/** Fixed database-truth rule, appended to every Stage 4 prompt (owner or built-in). */
export const RECORDS_RULE = `قاعدة إلزامية ثابتة — حقيقة قاعدة البيانات:
يُحظر تماماً تأكيد وجود أي طلب، أو ذكر كود طلب (#...)، أو طمأنة العميل بأن طلبه مسجل، إلا إذا كان الطلب موجوداً بالفعل وبشكل صريح داخل «الطلبات» أو «آخر_طلب_مفتوح» في بيانات_طلب_العميل بالملف الموحد. ذاكرة المحادثة السابقة (آخر_حالة_إجراء_وقرار) أو كلام العميل أو الرسائل القديمة ليست دليلاً على وجود الطلب في النظام.
إذا سأل العميل عن طلبه وكانت «حالة_سجلات_الطلبات» تقول إنه لا توجد طلبات: اختر «تصحيح فهم خاطئ» وأبلغه بوضوح أنه لا يوجد طلب مسجل حالياً، واختر «عرض اختيارات» لإعادة تسجيل الطلب إن رغب، ولا تطلب تأكيد عنوان أو كمية لطلب غير موجود.
في «وجه الخلاف»: قارن أيضاً ما ورد في الذاكرة السابقة أو سياق المحادثة بما هو مسجل فعلياً؛ إن ذُكر طلب في الذاكرة أو المحادثة وهو غير موجود في قاعدة البيانات فاذكر ذلك صراحة.`;

/** Output format line (technical only: maps the owner's 9 output sections to fixed JSON keys). */
export function stage4Instructions(custom?: string | null): string {
  const allowed = ALLOWED_DECISIONS.map((d) => `"${d}"`).join(" | ");
  return `${custom?.trim() || STAGE4_PROMPT}\n\n${RECORDS_RULE}\n\nOUTPUT FORMAT: return only one JSON object with these keys: {"situation_summary":"فهم موقف العميل","decisions":[${allowed}],"decision_details":[{"decision":"من القائمة المسموحة","required":"المطلوب","purpose":"الغرض"}],"decision_order":["ترتيب التنفيذ والعلاقات"],"required_info":["البيانات الناقصة أو التوضيحات المطلوبة"],"execution_requirements":{"requires_action":false,"action":"الإجراء المطلوب أو لا يوجد","inputs":{},"conditions":[],"missing_data":[],"expected_result":"النتيجة المتوقعة أو لا يوجد"},"reasons":"أسباب القرار","warnings_and_constraints":["التحذيرات والقيود"],"data_discrepancy":"وجه الخلاف بين البيانات المستخرجة من المحادثه والبيانات المستخرجه من قاعدة البيانات؛ إن كان له قيمة فلابد من تنبيه العميل بأن هناك معلومة تحتاج تصحيح، وإلا اكتب لا يوجد"}`;
}

export function stage4Input(unified: UnifiedFile, prevState?: unknown): string {
  return JSON.stringify({
    الملف_الموحد: unified,
    ...(prevState ? { آخر_حالة_إجراء_وقرار: prevState } : {}),
  });
}

const clean = (s: string) => s.trim().replace(/[.،؛:]+$/g, "").replace(/\s+/g, " ");
const ALLOWED_MAP = new Map<string, AllowedDecision>(ALLOWED_DECISIONS.map((d) => [clean(d).toLowerCase(), d]));

function matchDecision(v: unknown): AllowedDecision | null {
  if (typeof v !== "string") return null;
  const key = clean(v).toLowerCase();
  return ALLOWED_MAP.get(key) ?? null;
}

const str = (v: unknown, fallback = UNSET): string => {
  if (typeof v === "string") return v.trim() || fallback;
  if (v == null) return fallback;
  if (Array.isArray(v)) return v.length ? v.map((x) => str(x, "")).filter(Boolean).join("، ") || fallback : fallback;
  return String(v);
};

const strList = (v: unknown): string[] => {
  if (!Array.isArray(v)) return typeof v === "string" && v.trim() && v.trim() !== UNSET && v.trim() !== "لا يوجد" ? [v.trim()] : [];
  return v.map((x) => (typeof x === "string" ? x.trim() : x == null ? "" : String(x).trim())).filter((s) => !!s && s !== UNSET && s !== "لا يوجد");
};

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Parse Stage 4 AI output and strictly enforce the 16 allowed decisions. */
export function parseStage4(raw: Record<string, unknown>): Stage4Result {
  const rawDecisions = Array.isArray(raw["decisions"]) ? raw["decisions"] : typeof raw["decisions"] === "string" ? [raw["decisions"]] : [];
  const decisions: AllowedDecision[] = [];
  const rejected_decisions: string[] = [];
  for (const item of rawDecisions) {
    const matched = matchDecision(item);
    if (matched) {
      if (!decisions.includes(matched)) decisions.push(matched);
    } else if (typeof item === "string" && item.trim()) {
      rejected_decisions.push(item.trim());
    }
  }
  const detailsRaw = Array.isArray(raw["decision_details"]) ? raw["decision_details"] : [];
  const decision_details: DecisionDetail[] = detailsRaw
    .map((d) => rec(d))
    .map((d) => ({ decision: matchDecision(d["decision"]) ?? str(d["decision"], ""), required: str(d["required"], ""), purpose: str(d["purpose"], "") }))
    .filter((d) => d.decision || d.required);

  const er = rec(raw["execution_requirements"]);
  const actionText = str(er["action"], "لا يوجد");
  const hasActionDecision = decisions.includes("بدء إجراء") || decisions.includes("استكمال إجراء قائم");
  const requiresAction = er["requires_action"] === true || (hasActionDecision && actionText !== "لا يوجد" && actionText !== UNSET);

  return {
    situation_summary: str(raw["situation_summary"]),
    decisions,
    rejected_decisions,
    decision_details,
    decision_order: strList(raw["decision_order"]),
    required_info: strList(raw["required_info"]),
    execution_requirements: {
      requires_action: requiresAction,
      action: actionText,
      inputs: rec(er["inputs"]),
      conditions: strList(er["conditions"]),
      missing_data: strList(er["missing_data"]),
      expected_result: str(er["expected_result"], "لا يوجد"),
    },
    reasons: str(raw["reasons"], "لا يوجد"),
    warnings_and_constraints: strList(raw["warnings_and_constraints"]),
    data_discrepancy: str(raw["data_discrepancy"], "لا يوجد"),
  };
}