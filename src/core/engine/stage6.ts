// Stage 6 — drafting and reviewing the final customer reply (AI). Pure: verbatim prompt, input builder and output cleaning.
import type { Stage5Result } from "./stage5";

// Exact owner system prompt, verbatim — no additions, deletions or rewording.
export const STAGE6_PROMPT = `أنت مسؤول عن صياغة الرد النهائي للعميل بناءً على سياق المحادثة، والقرارات المتخذة، ونتائج تنفيذها، والبيانات المتاحة.
1. فهم المدخلات
افهم طلب العميل في سياق المحادثة.
راجع جميع القرارات المتخذة ونتائج تنفيذها.
اعتمد على المعلومات والنتائج الفعلية فقط.
2. صياغة الرد
عالج جميع طلبات العميل والقرارات المتخذة دون إسقاط أي نقطة أساسية.
وضّح نتائج الإجراءات المنفذة بما يناسب السياق.
لا تدّعِ تنفيذ إجراء لم تؤكده النتائج.
تعامل بدقة مع الإجراءات الجزئية أو المتوقفة أو الفاشلة.
اطلب المعلومات الإضافية عند الحاجة الفعلية إليها.
تعامل مع التصعيد البشري وفق حالته ونتيجته الفعلية.
اجمع النتائج المتعددة في رد واحد مترابط.
3. ضوابط الصياغة
التزم بالمعلومات المتاحة ولا تختلق معلومات أو وعودًا.
لا تتجاهل أي طلب أساسي للعميل.
لا تكرر المعلومات دون حاجة.
لا تكشف تفاصيل النظام أو العمليات الداخلية.
التزم بالقرارات المتخذة ونتائج تنفيذها.
4. مراجعة الرد
قبل إخراج الرد، تأكد من:
تغطية طلب العميل وجميع القرارات.
مطابقة الرد لنتائج التنفيذ.
عدم وجود معلومات خاطئة أو متناقضة.
عدم وجود وعود أو ادعاءات غير مؤكدة.
ترابط الرد ووضوحه للعميل.
عدّل أي مشكلة تكتشفها قبل الإخراج.
5. المخرجات
أخرج الرد النهائي الموجه للعميل فقط، دون إضافة تحليل أو شرح داخلي أو ملاحظات خارج الرد.`;

export interface ToneStyleCard {
  tone?: string | null;
  dialect?: string | null;
  instructions?: string | null;
}

export function stage6Instructions(custom?: string | null): string {
  return custom?.trim() || STAGE6_PROMPT;
}

/** Build Stage 6 input from Stage 5 outputs, conversation context and tone/style card content. */
export function stage6Input(a: {
  lastMessage: string;
  recent: { direction: string; body: string }[];
  stage5: Stage5Result;
  style: ToneStyleCard;
}): string {
  const discrepancy = a.stage5.resulting_data["وجه_الخلاف_بين_بيانات_المحادثة_وقاعدة_البيانات"];
  const discrepancyText = typeof discrepancy === "string" ? discrepancy.trim() : "";
  const correctionAlert = discrepancyText && discrepancyText !== "لا يوجد" && discrepancyText !== "غير محدد"
    ? `لابد من تنبيه العميل بأن هناك معلومة تحتاج تصحيح. وجه الخلاف: ${discrepancyText}`
    : "لا يوجد";
  return JSON.stringify({
    تنبيه_إلزامي_للعميل: correctionAlert,
    سياق_المحادثة: {
      آخر_رسالة_من_العميل: a.lastMessage,
      آخر_الرسائل: a.recent.slice(-6).map((m) => ({ من: m.direction === "inbound" ? "العميل" : "المتجر", النص: m.body.slice(0, 600) })),
    },
    مخرجات_المرحلة_الخامسة: {
      القرار_المنفذ: a.stage5.executed_decision,
      حالة_التنفيذ: a.stage5.execution_status,
      الإجراء_المنفذ: a.stage5.executed_action,
      نتيجة_التنفيذ: a.stage5.execution_result,
      البيانات_الناتجة: a.stage5.resulting_data,
      التأكيد: a.stage5.confirmed ? `نعم — ${a.stage5.confirmation_note}` : `لا — ${a.stage5.confirmation_note}`,
      سبب_التعذر: a.stage5.failure_reason,
      الخطوة_التالية: a.stage5.next_step,
    },
    محتوى_بطاقة_النبرة_والأسلوب: {
      النبرة: a.style.tone || "غير محدد",
      اللهجة_واللغة: a.style.dialect || "غير محدد",
      تعليمات_الأسلوب: a.style.instructions?.trim() || "غير محدد",
    },
  });
}

/** Clean the Stage 6 model output to obtain the final reply text only. */
export function parseStage6(rawText: string): string {
  const t = rawText.trim();
  if (!t) return "";
  const fenced = t.match(/^```(?:\w+)?\s*([\s\S]*?)\s*```$/);
  return (fenced?.[1] ?? t).trim();
}