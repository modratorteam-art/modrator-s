import { z } from "zod";
import { DEFINED_CARD_IDS, INTENT_IDS, MAX_HELPER_CARDS, type CardId, type IntentId, type ReceptionOutput as ReceptionContract, type ResolvedIntentOutput } from "./types";

const cardIdSchema = z.enum(DEFINED_CARD_IDS);
const intentSchema = z.enum(INTENT_IDS);
const recentMessageSchema = z.object({ role: z.string(), text: z.string(), sentAt: z.string().optional() });

/** المرحلة 1: مسموح بتطبيع الرسالة وتلخيص السياق؛ المدخلات الأصلية للقراءة فقط. نجاح: نية وشعور قابلان للتحديد. فشل/توقف: غموض جوهري أو إساءة عاجلة يستلزم الاستيضاح/التسليم البشري. ممنوع: تنفيذ إجراء أو اختلاق بيانات. */
export const ReceptionInputSchema = z.object({ workspaceId: z.string().min(1), conversationId: z.string().min(1), messageId: z.string().min(1), text: z.string(), channel: z.string(), customerId: z.string(), recentMessages: z.array(recentMessageSchema) });
export type ReceptionInput = z.infer<typeof ReceptionInputSchema>;
export const IntendedProductReferenceSchema = z.object({
  resolution: z.enum(["resolved", "ambiguous", "unspecified"]),
  rawMention: z.string().nullable(),
  normalizedHint: z.string().nullable(),
  ambiguousCandidates: z.array(z.string()).optional(),
});

export const ClassificationEvidenceSchema = z.object({
  matchedSignals: z.array(z.string()),
  conversationalAnchor: z.string().optional(),
  sentiment: z.enum(["positive", "neutral", "frustrated", "urgent"]),
});

export const ResolvedIntentOutputSchema = z.object({
  status: z.literal("resolved"),
  primaryIntent: intentSchema,
  routeId: z.string().regex(/^route_[a-z_]+$/) as unknown as z.ZodType<`route_${IntentId}`>,
  intendedProduct: IntendedProductReferenceSchema,
  customerGoal: z.string(),
  confidence: z.number().min(0).max(1),
  evidence: ClassificationEvidenceSchema,
});

export const ClarificationNeededOutputSchema = z.object({
  status: z.literal("clarification_needed"),
  clarificationReason: z.enum(["ambiguous_intent", "ambiguous_product", "conflicting_signals", "insufficient_context"]),
  candidateIntents: z.array(intentSchema).optional(),
  intendedProduct: IntendedProductReferenceSchema,
  clarificationPromptGoal: z.string(),
  confidence: z.number().min(0).max(1),
  evidence: ClassificationEvidenceSchema,
});

export const ReceptionOutputSchema = z.discriminatedUnion("status", [
  ResolvedIntentOutputSchema,
  ClarificationNeededOutputSchema,
]);
export type ReceptionOutput = ReceptionContract;

/** المرحلة 2: مسموح اختيار البطاقات والكيانات المطلوبة؛ مدخلات الاستقبال للقراءة فقط. نجاح: بطاقة رئيسية مطابقة للنية ومساعدون صالحون. فشل: نية غير محسومة. توقف: إحالة النية الغامضة للاستقبال. ممنوع: تغيير هوية الرسالة أو السماح للبطاقة المساعدة بالهيمنة. */
export interface PlanningInput { reception: z.infer<typeof ResolvedIntentOutputSchema>; availableCards: CardId[] }
export const PlanningInputSchema = z.object({ reception: ResolvedIntentOutputSchema, availableCards: z.array(cardIdSchema) });
export interface PlanningOutput { primaryCard: CardId; helperCards: CardId[]; requiredEntities: string[]; extractionDirectives: string[] }
export const PlanningOutputSchema = z.object({ primaryCard: cardIdSchema, helperCards: z.array(cardIdSchema).max(MAX_HELPER_CARDS), requiredEntities: z.array(z.string()), extractionDirectives: z.array(z.string()) });

/** المرحلة 3: مسموح باستخراج القيم وحالة الحقول؛ النص الأصلي وسياق الاستقبال للقراءة فقط. نجاح: فصل المؤكد عن المفقود والملتبس. فشل: تعارض أو تحقق غير كافٍ. توقف: لا تمرر بيانات ملتبسة للتنفيذ. ممنوع: استنتاج بيانات شخصية أو حقائق غير مذكورة. */
export interface ExtractionInput { reception: ResolvedIntentOutput; planning: PlanningOutput; text: string }
export const ExtractionInputSchema = z.object({ reception: ResolvedIntentOutputSchema, planning: PlanningOutputSchema, text: z.string() });
export interface CustomerInfo { name?: string; phone?: string; address?: string; region?: string }
export type FieldStatus = "confirmed" | "missing" | "conflicting" | "ambiguous";
export interface ExtractionOutput { productQuery?: string; resolvedProductId?: string; resolvedVariantId?: string; quantity?: number; customerInfo: CustomerInfo; trackingReference?: string; fieldStatus: Record<string, FieldStatus>; validationErrors: string[] }
const LegacyExtractionOutputSchema = z.object({ productQuery: z.string().optional(), resolvedProductId: z.string().optional(), resolvedVariantId: z.string().optional(), quantity: z.number().positive().optional(), customerInfo: z.object({ name: z.string().optional(), phone: z.string().optional(), address: z.string().optional(), region: z.string().optional() }), trackingReference: z.string().optional(), fieldStatus: z.record(z.string(), z.enum(["confirmed", "missing", "conflicting", "ambiguous"])), validationErrors: z.array(z.string()) });
const contactEntitiesSchema = z.object({ recipientName: z.string().optional(), phoneNumber: z.string().optional(), alternativePhone: z.string().optional(), normalizedPhone: z.string().optional() });
const shippingEntitiesSchema = z.object({ governorate: z.string().optional(), city: z.string().optional(), streetAddress: z.string().optional(), landmark: z.string().optional(), rawAddressText: z.string().optional() });
const orderEntitiesSchema = z.object({ productNameHint: z.string().optional(), variantHint: z.string().optional(), quantity: z.number().optional(), extractedPriceHint: z.number().optional() });
const contextualSignalEntitiesSchema = z.object({ orderTrackingNumber: z.string().optional(), complaintDetails: z.string().optional(), discountInquiry: z.boolean().optional(), shippingCostInquiry: z.boolean().optional(), warrantyInquiry: z.boolean().optional() });
export const UniversalExtractedEntitiesSchema = z.object({ contact: contactEntitiesSchema, shipping: shippingEntitiesSchema, order: orderEntitiesSchema, signals: contextualSignalEntitiesSchema, supersededHistory: z.array(z.object({ field: z.string(), previousValue: z.string(), newValue: z.string(), supersededAt: z.string(), reason: z.literal("customer_correction") })), rawUnstructuredFields: z.record(z.string(), z.unknown()).optional(), confidenceScore: z.number().min(0).max(1) });
export const EntityConfirmationRecordSchema = z.object({
  extractedEntities: z.object({ contact: contactEntitiesSchema, shipping: shippingEntitiesSchema, order: orderEntitiesSchema, signals: contextualSignalEntitiesSchema }),
  confirmedEntities: z.object({ contact: contactEntitiesSchema.optional(), shipping: shippingEntitiesSchema.optional(), order: orderEntitiesSchema.optional(), signals: contextualSignalEntitiesSchema.optional() }),
});
export const ExtractionOutputSchema = z.union([LegacyExtractionOutputSchema, UniversalExtractedEntitiesSchema]);

/** المرحلة 4: مسموح بتحديد نوع الرد أو الإجراء؛ البيانات المستخرجة والبطاقات للقراءة فقط. نجاح: قرار معلل ومتوافق مع الحقول. فشل: تناقض يستدعي clarify. توقف: handover_human عند طلب بشري/خطر. ممنوع: purchase_intent لا ينشئ طلباً؛ لا تنفيذ مع حقول ناقصة. */
export type DecisionType = "answer" | "clarify" | "execute_action" | "handover_human";
export type ActionType = "none" | "create_order" | "track_order" | "update_draft";
export interface DecisionInput { planning: PlanningOutput; extraction: ExtractionOutput; cardContents: unknown[] }
export const DecisionInputSchema = z.object({ planning: PlanningOutputSchema, extraction: ExtractionOutputSchema, cardContents: z.array(z.unknown()) });
export interface DecisionOutput { decisionType: DecisionType; actionType: ActionType; missingFields: string[]; actionPayload: Record<string, unknown> | null; reasoning: string }
const LegacyDecisionOutputSchema = z.object({ decisionType: z.enum(["answer", "clarify", "execute_action", "handover_human"]), actionType: z.enum(["none", "create_order", "track_order", "update_draft"]), missingFields: z.array(z.string()), actionPayload: z.record(z.string(), z.unknown()).nullable(), reasoning: z.string() });
export const ActionDecisionSchema = z.object({
  actionType: z.enum(["answer_inquiry", "clarify_details", "collect_order_data", "summarize_order_for_confirmation", "commit_order_request", "track_order_status", "escalate_to_human"]),
  requiredNextStep: z.string(),
  missingDataFields: z.array(z.string()),
  isOrderDataComplete: z.boolean(),
  isExplicitConfirmationReceived: z.boolean(),
  entitiesSnapshot: UniversalExtractedEntitiesSchema,
  decisionReason: z.string(),
});
export const DecisionOutputSchema = z.union([LegacyDecisionOutputSchema, ActionDecisionSchema]);

export interface FactPack { prices: number[]; numbers: number[]; phones: string[]; trustedStatements: string[]; deliveryPromise: string | null }
/** المرحلة 5: مسموح بتنفيذ العملية المصرح بها وجمع الحقائق; ההחלטה המתקבלת للقراءة فقط. نجاح: نتيجة موثقة أو skipped. فشل: خدمة التنفيذ غير متاحة. توقف: منع التنفيذ إذا لم يؤذن به. ممنوع: تنفيذ طلب غير مكتمل أو تغيير القرار. */
export interface ExecutionInput { decision: DecisionOutput; extraction: ExtractionOutput; workspaceId: string; conversationId: string }
export const ExecutionInputSchema = z.object({ decision: DecisionOutputSchema, extraction: ExtractionOutputSchema, workspaceId: z.string().min(1), conversationId: z.string().min(1) });
export interface OrderResult { orderId: string; reference: string; total: number }
export interface ExecutionOutput { executionStatus: "success" | "failed" | "skipped"; orderResult: OrderResult | null; trackingResult: Record<string, unknown> | null; factPack: FactPack }
export const ExecutionOutputSchema = z.object({ executionStatus: z.enum(["success", "failed", "skipped"]), orderResult: z.object({ orderId: z.string(), reference: z.string(), total: z.number() }).nullable(), trackingResult: z.record(z.string(), z.unknown()).nullable(), factPack: z.object({ prices: z.array(z.number()), numbers: z.array(z.number()), phones: z.array(z.string()), trustedStatements: z.array(z.string()), deliveryPromise: z.string().nullable() }) });

/** المرحلة 6: مسموح بصياغة النص فقط؛ القرار والحقائق للقراءة فقط. نجاح: مسودة تجيب النية وبالنبرة المطلوبة. فشل: لا يمكن صياغة رد موثوق. توقف: التسليم البشري يمنع الصياغة الآلية المرسلة. ممنوع: اختلاق أسعار أو وعود. */
export interface DraftingInput { reception: ResolvedIntentOutput; decision: DecisionOutput; execution: ExecutionOutput; responseVoice: unknown; primaryCard: unknown; helperCards: unknown[] }
export const DraftingInputSchema = z.object({ reception: ResolvedIntentOutputSchema, decision: DecisionOutputSchema, execution: ExecutionOutputSchema, responseVoice: z.unknown(), primaryCard: z.unknown(), helperCards: z.array(z.unknown()) });
export interface DraftingOutput { rawDraftText: string; intentAddressed: boolean }
export const DraftingOutputSchema = z.object({ rawDraftText: z.string(), intentAddressed: z.boolean() });

/** المرحلة 7: مسموح بتصحيح/حذف الادعاءات غير الموثقة؛ المسودة الأصلية والحقائق للقراءة فقط. نجاح: كل الادعاءات مدققة. فشل: تعذر إزالة ادعاء خطير. توقف: issue غير قابل للمعالجة يحول للبشر. ممنوع: إضافة حقيقة أو تجاوز verifyClaims. */
export interface VerificationInput { draftText: string; factPack: FactPack }
export const FactPackSchema = z.object({ prices: z.array(z.number()), numbers: z.array(z.number()), phones: z.array(z.string()), trustedStatements: z.array(z.string()), deliveryPromise: z.string().nullable() });
export const VerificationInputSchema = z.object({ draftText: z.string(), factPack: FactPackSchema });
export interface VerificationIssue { kind: string; value: string; action: "replaced" | "removed" }
export interface VerificationOutput { verifiedText: string; issuesFound: VerificationIssue[]; isClean: boolean }
export const VerificationOutputSchema = z.object({ verifiedText: z.string(), issuesFound: z.array(z.object({ kind: z.string(), value: z.string(), action: z.enum(["replaced", "removed"]) })), isClean: z.boolean() });

/** المرحلة 8: مسموح بإيداع/إرسال النص المؤكد فقط؛ معرفات المحادثة والنص المعتمد للقراءة فقط. نجاح: إرسال أو حفظ outbox مؤكد. فشل: blocked_by_guard أو failed. توقف: أي رفض من الحارس يمنع الإرسال. ممنوع: تعديل النص بعد التحقق أو تجاوز حواجز الإرسال. */
export interface DispatchInput { workspaceId: string; conversationId: string; customerId: string; verifiedText: string; attachments: string[] }
export const DispatchInputSchema = z.object({ workspaceId: z.string().min(1), conversationId: z.string().min(1), customerId: z.string(), verifiedText: z.string(), attachments: z.array(z.string()) });
export interface DispatchOutput { dispatched: boolean; outboxDraftId: string | null; deliveryStatus: "sent" | "blocked_by_guard" | "failed"; reason: string }
export const DispatchOutputSchema = z.object({ dispatched: z.boolean(), outboxDraftId: z.string().nullable(), deliveryStatus: z.enum(["sent", "blocked_by_guard", "failed"]), reason: z.string() });

export type { CardId, IntentId };
