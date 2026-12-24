import { z } from 'zod';

export const regionInput = z.object({
  name: z.string().trim().min(1, 'اكتب اسم المنطقة').max(160),
  price: z.number().finite().nonnegative('سعر الشحن لا يمكن أن يكون سالبًا').max(9999999999.99),
});
export const defaultShippingFeeInput = z
  .number()
  .finite()
  .nonnegative('سعر الشحن الافتراضي لا يمكن أن يكون سالبًا')
  .max(9999999999.99)
  .nullable();
export type ShippingRegion = { id: string; name: string; price: number };
