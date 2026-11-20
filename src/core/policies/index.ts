// Which account policy each account type may hold (mirrors SQL validate_account_policy).
import type { BusinessSystem } from "@/lib/systems";

export interface PolicyDef { key: string; title: string; hint: string }

const POLICIES: Record<BusinessSystem, PolicyDef[]> = {
  ecommerce: [{ key: "shipping_and_return_policy", title: "سياسة الشحن والاسترجاع", hint: "مدة الشحن، المناطق، التكلفة، شروط الاسترجاع والاستبدال." }],
  services: [{ key: "privacy_policy", title: "سياسة الخصوصية", hint: "كيف تُحفظ بيانات العميل ومن يطلع عليها." }],
};

export const policiesFor = (s: BusinessSystem): PolicyDef[] => POLICIES[s];
export const policyAllowed = (s: BusinessSystem, key: string) => POLICIES[s].some((p) => p.key === key);
