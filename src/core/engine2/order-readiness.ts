// Order readiness (pure): decides from the stage-5 final table — never from the bot's earlier questions —
// which order details the customer actually gave, which are really missing, and keeps the stage-9 decision
// consistent with the stage-10 create_order contract. Prices/shipping/totals are never computed here.
import { normalizeEgyptPhone, validAddress, validName, validQuantity, SLOT_LABELS, ORDER_SLOTS, type OrderSlot } from '@/core/orders/intake';
import type { DecisionResult, ObjectData } from './pipeline';

/** Structured order fields extracted in stage 1 under the product_order group (exact backend keys). */
export const ORDER_FIELDS = { recipient_name: 'اسم المستلم', phone: 'رقم الهاتف', governorate: 'المحافظة', shipping_address: 'العنوان التفصيلي', quantity: 'الكمية', variant: 'نوع السعر المطلوب' } as const;
export const UNKNOWN_VALUES = new Set(['', 'غير محدد', 'لا يوجد', 'غير معروف']);
/** Placeholder names given by channels before the customer wrote a real one. */
const PLACEHOLDER_NAME = /^(عميل|customer)\s+(messenger|whatsapp|ماسنجر|واتساب)?\s*\d*$/i;
const ORDER_INTENT = /(حجز|احجز|طلب|اطلب|أطلب|شراء|اشتري|أشتري|عاوز|عايز|عايزه|عاوزه|اوردر|أوردر|order)/i;

export interface OrderFacts {
  slots: { recipient_name: string | null; phone: string | null; governorate: string | null; shipping_address: string | null; quantity: number | null };
  variant: string | null;
  missing: OrderSlot[];
  complete: boolean;
  intent: boolean;
  openOrder: boolean;
}
const obj = (v: unknown): ObjectData => v && typeof v === 'object' && !Array.isArray(v) ? v as ObjectData : {};
const text = (v: unknown): string | null => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  return UNKNOWN_VALUES.has(s) ? null : s;
};
const latinDigits = (s: string) => s.replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
const WORD_QTY: Record<string, number> = { 'واحد': 1, 'واحده': 1, 'واحدة': 1, 'قطعه': 1, 'قطعة': 1, 'اتنين': 2, 'اثنين': 2, 'قطعتين': 2, 'تلاته': 3, 'ثلاثة': 3, 'اربعه': 4, 'أربعة': 4, 'خمسه': 5, 'خمسة': 5 };
export function parseQuantity(v: unknown): number | null {
  const s = text(v);
  if (!s) return null;
  const n = Number((latinDigits(s).match(/\d+/) ?? [])[0]);
  if (validQuantity(n)) return n;
  const w = Object.keys(WORD_QTY).find(k => s.includes(k));
  return w ? WORD_QTY[w] ?? null : null;
}

/** Reads the customer's order details: stage-1 fields first, then the conversation's own customer record. */
export function orderFacts(finalTable: ObjectData): OrderFacts {
  const ai = obj(finalTable['ai_table']);
  const po = obj(ai['product_order']);
  const records = obj(obj(finalTable['code_table'])['customer_records']);
  const customer = obj(records['customer']);
  const name = text(po[ORDER_FIELDS.recipient_name]) ?? (() => { const n = text(customer['name']); return n && !PLACEHOLDER_NAME.test(n) ? n : null; })();
  const phone = normalizeEgyptPhone(text(po[ORDER_FIELDS.phone])) ?? normalizeEgyptPhone(text(customer['phone']));
  const gov = text(po[ORDER_FIELDS.governorate]) ?? text(customer['governorate']);
  const addr = text(po[ORDER_FIELDS.shipping_address]) ?? text(customer['address']);
  const slots = {
    recipient_name: name && validName(name) ? name : null,
    phone,
    governorate: gov && gov.length >= 2 ? gov : null,
    shipping_address: addr && validAddress(addr) ? addr : null,
    quantity: parseQuantity(po[ORDER_FIELDS.quantity]),
  };
  const missing = ORDER_SLOTS.filter(k => slots[k] == null);
  const intentText = [obj(ai['topic'])['النية'], obj(ai['actions'])['الإجراء المطلوب'], obj(ai['customer'])['قرار العميل'], po['الطلب']].map(text).filter(Boolean).join(' ');
  return { slots, variant: text(po[ORDER_FIELDS.variant]), missing, complete: missing.length === 0, intent: ORDER_INTENT.test(intentText), openOrder: records['latest_active_order'] != null };
}

const SLOT_WORDS: Record<OrderSlot, RegExp> = {
  recipient_name: /(اسم)/, phone: /(رقم|هاتف|تليفون|تلفون|موبايل|phone)/i, governorate: /(محافظ|مدينه|مدينة)/,
  shipping_address: /(عنوان|address)/i, quantity: /(كمي|عدد|قطع)/,
};
/** Items of a missing list that name an order detail the customer already gave are dropped; the rest stay. */
export function realMissing(items: string[], facts: OrderFacts): string[] {
  return items.filter(item => {
    const named = ORDER_SLOTS.filter(k => SLOT_WORDS[k].test(item));
    return !named.length || named.some(k => facts.missing.includes(k));
  });
}
export const orderInputs = (facts: OrderFacts) => ({ ...facts.slots, ...(facts.variant ? { variant: facts.variant } : {}) });

/**
 * Keeps stage 9 consistent with stage 10: a create_order decision carries the details the customer gave and
 * only truly missing data; a "missing information" request for details already given becomes create_order
 * when the intent is an order, everything is present and no order is open. Anything else is left untouched.
 */
export function enforceOrderDecision(result: DecisionResult, facts: OrderFacts, system: string): DecisionResult {
  if (system !== 'ecommerce') return result;
  const hasCreate = result.decisions.some(d => d.action === 'create_order');
  let converted = false;
  const decisions = result.decisions.map(d => {
    if (d.action === 'create_order') {
      return { ...d, inputs: { ...orderInputs(facts), ...Object.fromEntries(Object.entries(d.inputs).filter(([, v]) => text(v) != null)) }, missing_data: realMissing(d.missing_data, facts) };
    }
    const asksOrderData = (d.decision === 'طلب معلومات ناقصة' || d.decision === 'طلب توضيح') && !d.action;
    if (asksOrderData && !hasCreate && facts.complete && facts.intent && !facts.openOrder && d.missing_data.length > 0 || (d.decision === 'طلب معلومات ناقصة' && !d.action && !hasCreate && facts.complete && facts.intent && !facts.openOrder)) {
      const left = realMissing(d.missing_data, facts);
      if (left.length) return { ...d, missing_data: left };
      if (converted) return null;
      converted = true;
      return { decision: 'بدء إجراء' as const, purpose: 'إنشاء الطلب ببيانات العميل المكتملة', action: 'create_order', inputs: orderInputs(facts), conditions: d.conditions, missing_data: [], expected_result: 'تسجيل الطلب وتأكيده للعميل' };
    }
    if (d.decision === 'طلب معلومات ناقصة') return { ...d, missing_data: realMissing(d.missing_data, facts) };
    return d;
  }).filter((d): d is NonNullable<typeof d> => d != null);
  return { ...result, decisions };
}
export const missingLabels = (facts: OrderFacts) => facts.missing.map(k => SLOT_LABELS[k]);
