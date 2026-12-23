// Shared system instructions for the defined-cards AI runtime.

/**
 * Appended to every AI call. Forbids inventing facts outside the FactPack.
 */
export const FACTS_GUARD = `
قواعد حاسمة لا استثناء فيها:
1. اعتمد حصرياً وبدقة تامة على البيانات الواردة في حزمة الحقائق (FactPack) المرفقة بالبرومبت.
2. يُحظر تماماً اختراع أو افتراض أي أسعار أو أرقام تليفون أو عناوين أو شروط شحن غير مذكورة نصاً في الحقائق.
3. إذا سأل العميل عن معلومة غير موجودة في حزمة الحقائق، أجب بذوق ولطف أنك ستتأكد له من الإدارة، ولا تخترع الإجابة من عندك أبداً.
`.trim();
