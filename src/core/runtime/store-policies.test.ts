import { describe, expect, it } from 'vitest';
import { EMPTY_POLICIES, policyFacts, policyClaimFacts, responseInstructions, regionInput } from './store-policies';
import { verifyClaims } from './claims';
import { FACTS_GUARD } from './instructions';

describe('store policies', () => {
  it('passes all free-text policies, including other policies, without rewriting', () => {
    const policies = { shipping: 'الشحن لكل المحافظات', delivery: 'التوصيل خلال 3 أيام', exchange: 'الاستبدال خلال 7 أيام', returns: 'المرتجع خلال 14 يوم', inspection: 'المعاينة متاحة مع المندوب', other: 'الدفع عند الاستلام' };
    expect(Object.values(policyFacts(policies, []).policies)).toEqual(Object.values(policies));
  });
  it('keeps separate region prices including free shipping', () => {
    expect(policyFacts(EMPTY_POLICIES, [{ id: 'a', name: 'القاهرة', price: 60 }, { id: 'b', name: 'الجيزة', price: 0 }]).shipping).toEqual([{ region: 'القاهرة', price: 60, currency: 'EGP' }, { region: 'الجيزة', price: 0, currency: 'EGP' }]);
    expect(regionInput.safeParse({ name: 'القاهرة', price: -1 }).success).toBe(false);
    expect(regionInput.safeParse({ name: 'القاهرة', price: 0 }).success).toBe(true);
  });
  it('preserves delivery and inspection guarantees literally saved in policies', () => {
    const policies = { ...EMPTY_POLICIES, delivery: 'التوصيل خلال 3 أيام', inspection: 'المعاينة مضمونة مع المندوب' };
    const facts = policyClaimFacts(policies, [{ id: 'a', name: 'القاهرة', price: 60 }]);
    expect(verifyClaims('التوصيل خلال 3 أيام. المعاينة مضمونة مع المندوب.', facts).ok).toBe(true);
    expect(verifyClaims('التوصيل بكرة', facts).ok).toBe(false);
    expect(verifyClaims('الشحن 60 جنيه', facts).ok).toBe(true);
    expect(verifyClaims('الشحن 90 جنيه', facts).ok).toBe(false);
  });
  it('applies each workspace tone without weakening the facts contract', () => {
    const styled = responseInstructions('اكتب بالعامية المصرية', 'اكتب بالفصحى باختصار');
    expect(styled).toContain('اكتب بالفصحى باختصار');
    expect(styled.endsWith(FACTS_GUARD)).toBe(true);
    expect(responseInstructions('تعليمات محفوظة', '')).toBe('تعليمات محفوظة');
  });
});
