// Unit price for an engine-created order (pure). The item's own price wins; otherwise the price option the
// customer named, the only option, or a question — never the cheapest/highest or an unapproved default.
import { pickOption, type PriceOption } from './intake';

export type UnitPrice =
  | { kind: 'priced'; price: number; variant: string | null; variantId: string | null }
  | { kind: 'ask'; options: { name: string; price: number }[] }
  | { kind: 'none' };

export function orderUnitPrice(itemPrice: number | null, variants: PriceOption[], wanted: string | null): UnitPrice {
  const priced = variants.filter(v => v.price != null && Number.isFinite(Number(v.price)) && Number(v.price) >= 0);
  // With priced options, a named option takes precedence over the base price.
  if (priced.length && wanted) {
    const p = pickOption(priced, wanted, null);
    if (p.kind === 'picked') return { kind: 'priced', price: p.option.price, variant: p.option.name, variantId: p.option.id };
  }
  if (itemPrice != null && Number.isFinite(itemPrice) && itemPrice >= 0) return { kind: 'priced', price: itemPrice, variant: null, variantId: null };
  const p = pickOption(priced, null, null);
  if (p.kind === 'picked') return { kind: 'priced', price: p.option.price, variant: p.option.name, variantId: p.option.id };
  if (p.kind === 'ask') return { kind: 'ask', options: p.options.map(o => ({ name: o.name, price: o.price })) };
  return { kind: 'none' };
}
