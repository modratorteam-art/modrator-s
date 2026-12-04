import { z } from "zod";

export const guidanceCardTypeSchema = z.enum([
  "conditional_fact",
  "behavior_rule",
  "routing_override",
]);
export const guidanceScopeSchema = z.enum([
  "global",
  "product",
  "shipping",
  "purchase",
  "order_manage",
  "objection",
  "clarification",
]);
export type GuidanceCardType = z.infer<typeof guidanceCardTypeSchema>;
export type GuidanceScope = z.infer<typeof guidanceScopeSchema>;

export const activationSchema = z.object({
  intents: z.array(z.string().min(1).max(80)).max(12).default([]),
  keywords: z.array(z.string().min(1).max(120)).max(20).default([]),
  product_id: z.string().uuid().nullable().default(null),
  scopes: z.array(guidanceScopeSchema).max(7).default([]),
});
export type GuidanceActivation = z.infer<typeof activationSchema>;

export const guidanceCardInputSchema = z.object({
  title: z.string().trim().min(2).max(160),
  card_type: guidanceCardTypeSchema,
  scope: guidanceScopeSchema,
  activation: activationSchema,
  content: z.string().trim().min(1).max(10000),
  active: z.boolean().default(true),
  priority: z.number().int().min(0).max(1000).default(50),
  product_id: z.string().uuid().nullable().default(null),
  section: z.string().trim().max(120).nullable().default(null),
  source_reference: z.string().trim().max(500).nullable().default(null),
  target_capability: z.string().trim().min(1).max(120),
});
export type GuidanceCard = z.infer<typeof guidanceCardInputSchema> & {
  id: string;
  workspace_id: string;
  prompt_id: string | null;
  created_at: string;
  updated_at: string;
};

export const guidanceExtractionSchema = z.object({
  cards: z.array(guidanceCardInputSchema).min(1).max(20),
});

export const guidanceCardLabels: Record<GuidanceCardType, string> = {
  conditional_fact: "معلومة مشروطة",
  behavior_rule: "قاعدة سلوكية",
  routing_override: "توجيه مسار آمن",
};
export const guidanceScopeLabels: Record<GuidanceScope, string> = {
  global: "عام",
  product: "منتج أو قسم",
  shipping: "الشحن",
  purchase: "الشراء",
  order_manage: "إدارة الطلب",
  objection: "اعتراضات",
  clarification: "الاستيضاح",
};
