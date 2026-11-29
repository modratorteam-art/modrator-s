const norm = (s: string) => s.toLowerCase().replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').trim();

/** Scoped active item names, then linked item, then the sole active item. */
export function pickItems<T extends { id: string; name: string }>(items: T[], product: string, currentItemId: string | null): T[] {
  const p = norm(product);
  if (p && product !== 'غير محدد') {
    const hits = items.filter(i => { const n = norm(i.name); return n && (p.includes(n) || n.includes(p)); });
    if (hits.length) return hits;
  }
  const current = items.find(i => i.id === currentItemId);
  if (current) return [current];
  const only = items[0];
  return items.length === 1 && only ? [only] : [];
}