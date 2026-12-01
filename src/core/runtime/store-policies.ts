import { z } from 'zod';
import { FACTS_GUARD } from './instructions';
import { normalizeDigits, type FactPack } from './claims';

export const POLICY_FIELDS = [
  ['shipping', 'سياسة الشحن'], ['delivery', 'مواعيد ومدة التوصيل'],
  ['exchange', 'سياسة الاستبدال'], ['returns', 'سياسة المرتجع'],
  ['inspection', 'سياسة المعاينة'], ['other', 'سياسات أخرى'],
] as const;
export const policyInput = z.object({
  shipping: z.string().max(12000), delivery: z.string().max(12000), exchange: z.string().max(12000),
  returns: z.string().max(12000), inspection: z.string().max(12000), other: z.string().max(12000),
});
export type Policies = z.infer<typeof policyInput>;
export const EMPTY_POLICIES: Policies = { shipping: '', delivery: '', exchange: '', returns: '', inspection: '', other: '' };
export const regionInput = z.object({ name: z.string().trim().min(1, 'اكتب اسم المنطقة').max(160), price: z.number().finite().nonnegative('سعر الشحن لا يمكن أن يكون سالبًا').max(9999999999.99) });
export type ShippingRegion = { id: string; name: string; price: number };
export function responseInstructions(base: string, tone: string) {
  return tone.trim() ? `${base}\n\nأسلوب ونبرة الرد المحددة لهذا الحساب (تتقدم على أي تعليمات سابقة تخص اللهجة أو النبرة أو طول الرد فقط):\n${tone.trim()}\n\n${FACTS_GUARD}` : base;
}
export function policyFacts(policies: Policies, regions: ShippingRegion[]) {
  return {
    policies: Object.fromEntries(POLICY_FIELDS.filter(([k]) => policies[k].trim()).map(([k, label]) => [label, policies[k]])),
    shipping: regions.map(({ name, price }) => ({ region: name, price, currency: 'EGP' })),
  };
}
export function policyClaimFacts(policies: Policies, regions: ShippingRegion[]): FactPack {
  const statements = POLICY_FIELDS.flatMap(([k]) => normalizeDigits(policies[k]).split(/[.!؟?\n]+/).map(s => s.trim()).filter(Boolean));
  const text = normalizeDigits(POLICY_FIELDS.map(([k]) => policies[k]).join('\n'));
  return { prices: regions.map(r => r.price).concat(Array.from(text.matchAll(/(\d+(?:\.\d+)?)\s*(?:جنيه|ج\.?م|EGP)/gi), m => Number(m[1]))),
    numbers: Array.from(text.matchAll(/\d+(?:\.\d+)?/g), m => Number(m[0])), phones: text.match(/(?:\+?2)?01[0125]\d{8}/g) ?? [],
    deliveryPromise: policies.delivery.trim() || null, trustedStatements: statements };
}
