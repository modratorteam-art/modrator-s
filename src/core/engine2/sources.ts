import { z } from 'zod';
import { engine2MediaSchema } from './media';

export const conditionCategories = ['customer', 'product', 'order', 'conversation', 'told', 'quantity'] as const;
export const conditionSchema = z.object({
  category: z.enum(conditionCategories), label: z.string().trim().min(1).max(300),
  criterion: z.string().trim().max(12000).default(''), attachments: engine2MediaSchema,
});
export const guidance2Schema = z.object({
  customer_trigger: z.string().trim().max(12000),
  reply_text: z.string().trim().max(24000),
  action_text: z.string().trim().max(12000).default(''),
  trigger_attachments: engine2MediaSchema, reply_attachments: engine2MediaSchema, action_attachments: engine2MediaSchema,
  item_id: z.string().uuid().nullable().default(null),
  condition_ids: z.array(z.string().uuid()).default([]).transform(ids => [...new Set(ids)]),
}).refine(c => !!c.customer_trigger || c.trigger_attachments.length > 0, 'أضف سؤالًا أو صورة أو صوتًا').refine(c => !!c.reply_text || c.reply_attachments.length > 0 || !!c.action_text || c.action_attachments.length > 0, 'أضف ردًا أو إجراءً أو مرفقًا');
export function verifyConditionScope(ids: string[], rows: { id: string }[]) {
  if (ids.some(id => !rows.some(row => row.id === id))) throw new Error('أحد الضوابط لا ينتمي لمساحة العمل والنظام الحاليين');
}