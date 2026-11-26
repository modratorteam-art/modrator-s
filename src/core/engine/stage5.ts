// Stage 5 — decision execution (code). Pure: path classification, verification, action planning and structured output.
import type { UnifiedFile } from "./stage23";
import type { AllowedDecision, Stage4Result } from "./stage4";

export type ExecutionPath = "action" | "pass_through";
export type ExecutionStatus = "نجح" | "فشل" | "جزئي" | "متوقف";
export type NextStep = "تسليم" | "تمرير" | "استكمال" | "إعادة محاولة" | "تصعيد";
export type ActionKind = "escalate" | "create_order" | "update_order" | "cancel_order" | "create_booking" | "update_customer" | "unsupported";

/** Exact 8 outputs mandated by the Stage 5 specification, plus execution path trace. */
export interface Stage5Result {
  path: ExecutionPath;
  steps_trace: string[];
  executed_decision: string;
  execution_status: ExecutionStatus;
  executed_action: string;
  execution_result: string;
  resulting_data: Record<string, unknown>;
  confirmed: boolean;
  confirmation_note: string;
  failure_reason: string;
  next_step: NextStep;
}

export interface ActionPlan {
  path: ExecutionPath;
  actionKind: ActionKind | null;
  actionLabel: string;
  inputs: Record<string, unknown>;
  missingData: string[];
  blockedReason: string | null;
  nextStepOnBlock: NextStep;
}

const ACTION_DECISIONS: ReadonlySet<AllowedDecision> = new Set(["بدء إجراء", "استكمال إجراء قائم"]);
const norm = (s: string) => s.toLowerCase().replace(/[\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();

/** Classify the requested programmatic action into a concrete code handler. */
export function detectActionKind(stage4: Stage4Result): ActionKind {
  if (stage4.decisions.includes("تصعيد لموظف بشري")) return "escalate";
  const txt = norm(`${stage4.execution_requirements.action} ${stage4.execution_requirements.expected_result}`);
  if (/تصعيد|موظف|بشري|تحويل.*فريق|escalat|handoff/.test(txt)) return "escalate";
  if (/الغاء.*طلب|حذف.*طلب|cancel.*order/.test(txt)) return "cancel_order";
  if (/تعديل.*طلب|تحديث.*طلب|تغيير.*طلب|update.*order|modify.*order/.test(txt)) return "update_order";
  if (/انشاء.*طلب|تسجيل.*طلب|عمل.*طلب|تاكيد.*طلب|طلب جديد|شراء|create.*order|place.*order/.test(txt)) return "create_order";
  if (/حجز|موعد|استشاره|booking|appointment/.test(txt)) return "create_booking";
  if (/تحديث.*بيانات.*عميل|تعديل.*بيانات.*عميل|حفظ.*بيانات|update.*customer/.test(txt)) return "update_customer";
  return "unsupported";
}

/** Fixed Step 1 (التحقق): decide Path 1 vs Path 2 and validate prerequisites before executing anything. */
export function verifyAndPlanStage5(stage4: Stage4Result): ActionPlan {
  if (!stage4.decisions.length) {
    return {
      path: "pass_through", actionKind: null, actionLabel: "لا يوجد", inputs: {}, missingData: [],
      blockedReason: "لم يصدر قرار صالح من القائمة المسموحة في المرحلة الرابعة", nextStepOnBlock: "تصعيد",
    };
  }

  const isEscalate = stage4.decisions.includes("تصعيد لموظف بشري");
  const needsAction = isEscalate || stage4.execution_requirements.requires_action || stage4.decisions.some((d) => ACTION_DECISIONS.has(d));
  if (!needsAction) {
    return {
      path: "pass_through", actionKind: null, actionLabel: "لا يوجد", inputs: {}, missingData: stage4.execution_requirements.missing_data,
      blockedReason: null, nextStepOnBlock: "تمرير",
    };
  }

  const kind = detectActionKind(stage4);
  const actionLabel = isEscalate ? "تصعيد المحادثة لموظف بشري" : stage4.execution_requirements.action;
  const missing = stage4.execution_requirements.missing_data;
  if (kind !== "escalate" && missing.length > 0) {
    return {
      path: "action", actionKind: kind, actionLabel, inputs: stage4.execution_requirements.inputs, missingData: missing,
      blockedReason: `بيانات ناقصة تمنع تنفيذ الإجراء: ${missing.join("، ")}`, nextStepOnBlock: "استكمال",
    };
  }

  return {
    path: "action", actionKind: kind, actionLabel, inputs: stage4.execution_requirements.inputs, missingData: [],
    blockedReason: null, nextStepOnBlock: "تصعيد",
  };
}

const decisionLabel = (s4: Stage4Result) => (s4.decisions.length ? s4.decisions.join(" + ") : "لا يوجد");

/** Path 2 (قرار لا يتطلب تنفيذ إجراء): تحقق ← مخرجات ← تأكيد ← تمرير */
export function executePassThrough(stage4: Stage4Result, unified: UnifiedFile): Stage5Result {
  const plan = verifyAndPlanStage5(stage4);
  if (plan.blockedReason) {
    return {
      path: "pass_through",
      steps_trace: ["تحقق", "مخرجات", "تأكيد"],
      executed_decision: decisionLabel(stage4),
      execution_status: "متوقف",
      executed_action: "لا يوجد",
      execution_result: "تعذر تمرير القرار لعدم اكتمال التحقق",
      resulting_data: {},
      confirmed: false,
      confirmation_note: plan.blockedReason,
      failure_reason: plan.blockedReason,
      next_step: plan.nextStepOnBlock,
    };
  }

  const hasInfo = unified.الجزء_الأول_بيانات_المنتج.length > 0 || unified.الجزء_الثاني_بيانات_صفحة_الدمج.length > 0;
  const hasCustomerData = Object.values(unified.بيانات_طلب_العميل).some((v) =>
    Array.isArray(v) ? v.length > 0 : v != null && (typeof v !== "object" || Object.keys(v as Record<string, unknown>).length > 0),
  );
  const needsInfoOnly = stage4.decisions.length === 1 && stage4.decisions[0] === "الرد بالمعلومات";
  const confirmed = !needsInfoOnly || hasInfo || hasCustomerData;

  return {
    path: "pass_through",
    steps_trace: ["تحقق", "مخرجات", "تأكيد", "تمرير"],
    executed_decision: decisionLabel(stage4),
    execution_status: confirmed ? "نجح" : "جزئي",
    executed_action: "لا يوجد",
    execution_result: confirmed
      ? "تم التحقق من القرار وتجهيز البيانات المرتبطة به لتمريرها لمرحلة صياغة الرد"
      : "القرار لا يتطلب إجراءً برمجيًا لكن البيانات المستخرجة غير مكتملة للرد بالمعلومات",
    resulting_data: {
      فهم_موقف_العميل: stage4.situation_summary,
      تفاصيل_القرارات: stage4.decision_details,
      ترتيب_القرارات: stage4.decision_order,
      المعلومات_المطلوبة: stage4.required_info,
      وجه_الخلاف_بين_بيانات_المحادثة_وقاعدة_البيانات: stage4.data_discrepancy,
      بيانات_المنتج: unified.الجزء_الأول_بيانات_المنتج,
      بيانات_صفحة_الدمج: unified.الجزء_الثاني_بيانات_صفحة_الدمج,
      بيانات_العميل_والطلبات: unified.بيانات_طلب_العميل,
    },
    confirmed,
    confirmation_note: confirmed ? "تم التحقق من سلامة القرار واكتمال المخرجات" : "البيانات المرتبطة بالقرار غير متوفرة بالكامل",
    failure_reason: confirmed ? "لا يوجد" : "لا توجد بيانات كافية في الملف الموحد للرد بالمعلومات",
    next_step: confirmed ? "تمرير" : "تصعيد",
  };
}

/** Path 1 (قرار يتطلب تنفيذ إجراء): تحقق ← إجراء ← مخرجات ← تأكيد ← تسليم (or blocked/failed result). */
export function buildActionResult(a: {
  stage4: Stage4Result;
  status: ExecutionStatus;
  executedAction: string;
  resultText: string;
  resultingData: Record<string, unknown>;
  confirmed: boolean;
  confirmationNote: string;
  failureReason?: string;
  nextStep: NextStep;
  ranAction: boolean;
}): Stage5Result {
  const trace = a.ranAction
    ? (a.confirmed ? ["تحقق", "إجراء", "مخرجات", "تأكيد", "تسليم"] : ["تحقق", "إجراء", "مخرجات", "تأكيد"])
    : ["تحقق", "مخرجات", "تأكيد"];
  return {
    path: "action",
    steps_trace: trace,
    executed_decision: decisionLabel(a.stage4),
    execution_status: a.status,
    executed_action: a.executedAction,
    execution_result: a.resultText,
    resulting_data: {
      ...a.resultingData,
      وجه_الخلاف_بين_بيانات_المحادثة_وقاعدة_البيانات: a.stage4.data_discrepancy,
    },
    confirmed: a.confirmed,
    confirmation_note: a.confirmationNote,
    failure_reason: a.failureReason ?? "لا يوجد",
    next_step: a.nextStep,
  };
}