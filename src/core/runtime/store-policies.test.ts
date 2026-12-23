import { describe, expect, it } from 'vitest';
import { regionInput } from './store-policies';

describe('shipping regions', () => {
  it('accepts a valid region and price', () => {
    expect(regionInput.safeParse({ name: 'القاهرة', price: 60 }).success).toBe(true);
    expect(regionInput.safeParse({ name: 'الجيزة', price: 0 }).success).toBe(true);
  });
  it('rejects a negative price and an empty name', () => {
    expect(regionInput.safeParse({ name: 'القاهرة', price: -1 }).success).toBe(false);
    expect(regionInput.safeParse({ name: '', price: 60 }).success).toBe(false);
  });
});
