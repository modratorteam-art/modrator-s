import { describe, it, expect } from 'vitest';
import { normalizeFields, splitChoices, statusOf, UnreadableOutput, UNKNOWN } from './normalization';
import { inboundMime, kindOf } from '@/core/media';
const F = ['المنتج', 'الطلب'];
describe('AI output normalization', () => {
  it('trims spaces in keys and values', () => {
    const r = normalizeFields({ ' المنتج ': '  ساعة  يد ', 'الطلب': 'لا' }, F);
    expect(r.values).toEqual({ 'المنتج': 'ساعة يد', 'الطلب': 'لا' });
    expect(r.report.corrections.length).toBeGreaterThan(0);
  });
  it('fixes small spelling differences (hamza, ta marbuta, tatweel, underscore)', () => {
    expect(normalizeFields({ 'المنـتج': 'x', 'الطلب': 'y' }, F).values['المنتج']).toBe('x');
    expect(normalizeFields({ 'حالة_المحادثه': 'جديدة' }, ['حالة المحادثة']).values).toEqual({ 'حالة المحادثة': 'جديدة' });
    expect(normalizeFields({ 'الإجراء المطلوب': 'a' }, ['الاجراء المطلوب']).values['الاجراء المطلوب']).toBe('a');
  });
  it('fills a missing optional field with unknown instead of failing', () => {
    const r = normalizeFields({ 'المنتج': 'x' }, F);
    expect(r.values['الطلب']).toBe(UNKNOWN); expect(r.report.missing).toEqual(['الطلب']); expect(statusOf(r.report, 2)).toBe('partial');
  });
  it('ignores and records unexpected keys', () => {
    const r = normalizeFields({ 'المنتج': 'x', 'الطلب': 'y', 'شيء آخر': 'z' }, F);
    expect(r.values).toEqual({ 'المنتج': 'x', 'الطلب': 'y' }); expect(r.report.unknown_keys).toEqual(['شيء آخر']);
  });
  it('unifies null / empty / "null" into one unknown marker', () => {
    expect(normalizeFields({ 'المنتج': null, 'الطلب': 'null' }, F).values).toEqual({ 'المنتج': UNKNOWN, 'الطلب': UNKNOWN });
    expect(normalizeFields({ 'المنتج': '', 'الطلب': 'غير معروف' }, F).values).toEqual({ 'المنتج': UNKNOWN, 'الطلب': UNKNOWN });
  });
  it('conflicting duplicates become unknown, identical duplicates are kept', () => {
    const c = normalizeFields({ 'المنتج': 'ساعة', ' المنتج': 'حذاء', 'الطلب': 'x' }, F);
    expect(c.values['المنتج']).toBe(UNKNOWN); expect(c.report.conflicts).toEqual(['المنتج']);
    expect(normalizeFields({ 'المنتج': 'ساعة', 'المنتج ': 'ساعة', 'الطلب': 'x' }, F).values['المنتج']).toBe('ساعة');
  });
  it('never maps a key that matches more than one field', () => {
    const r = normalizeFields({ 'a': '1' }, ['b', 'c'], { a: 'b', 'a ': 'c' });
    expect(r.values).toEqual({ b: UNKNOWN, c: UNKNOWN }); expect(r.report.unknown_keys).toEqual(['a']);
  });
  it('converts arrays/numbers and unwraps a single wrapper object', () => {
    expect(normalizeFields({ result: { 'المنتج': ['ساعة', 'حزام'], 'الطلب': 2 } }, F).values).toEqual({ 'المنتج': 'ساعة، حزام', 'الطلب': '2' });
  });
  it('rejects unreadable output', () => expect(() => normalizeFields('text', F)).toThrow(UnreadableOutput));
  it('splits on Arabic and English separators and dedupes', () => expect(splitChoices(' أ ,ب،ب ؛ ج')).toEqual(['أ', 'ب', 'ج']));
});
describe('Meta inbound attachment type', () => {
  it('a Meta voice note labelled video/mp4 is stored as audio', () => {
    expect(inboundMime('audio', 'video/mp4')).toBe('audio/mp4');
    expect(kindOf(inboundMime('audio', 'video/mp4; codecs=mp4a')!)).toBe('audio');
  });
  it('does not accept unsupported files blindly', () => {
    expect(inboundMime('audio', 'application/pdf')).toBeNull();
    expect(inboundMime('image', 'video/mp4')).toBeNull();
  });
});
