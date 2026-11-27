// Stages 2 and 3 (code). Pure: build the information index, pick requested values, and merge everything into one file.
import { UNSET, type IndexEntry, type Stage1Result } from "./stage1";

export interface MergeInfoEntry {
  section_name: string;
  section_id: string;
  subsection_name: string;
  subsection_id: string;
  info_name: string;
  info_id: string;
  info_value: string;
  use_when: string;
  do_not_use_when: string;
  usage_conditions: string;
  use_with_whom: string;
  do_not_use_with_whom: string;
  priority: string;
  status: string;
  source_method: string;
  updated_at: string;
  attachments?: unknown;
}

/** Index of active entries from the Information Merge Page without actual values. */
export function buildIndex(entries: MergeInfoEntry[]): IndexEntry[] {
  return entries
    .filter((e) => e.status === "active" && e.info_id.trim() && e.info_name.trim())
    .map((e) => ({
      name: e.info_name.trim(),
      id: e.info_id.trim(),
      branch1: e.section_name.trim() || UNSET,
      branch2: e.subsection_name.trim() || UNSET,
    }));
}

const norm = (s: string) => s.toLowerCase().replace(/[\u064B-\u0652]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").trim();

/** All matching items mentioned by Stage 1; else current conversation item; else the only active item. */
export function pickItems<T extends { id: string; name: string }>(items: T[], product: string, currentItemId: string | null): T[] {
  const p = norm(product);
  if (p && product !== UNSET) {
    const hits = items.filter((i) => { const n = norm(i.name); return n && (p.includes(n) || n.includes(p)); });
    if (hits.length > 0) return hits;
  }
  const current = items.find((i) => i.id === currentItemId);
  if (current) return [current];
  return items.length === 1 ? [items[0]!] : [];
}

/** Item the customer means: name match on the AI's product, else the conversation's item, else the only active item. */
export function pickItem<T extends { id: string; name: string }>(items: T[], product: string, currentItemId: string | null): T | null {
  const matched = pickItems(items, product, currentItemId);
  return matched.length === 1 ? matched[0]! : (items.find((i) => i.id === currentItemId) ?? null);
}

export interface Stage2File {
  stage1: Stage1Result;
  products: Record<string, unknown>[];
  info: MergeInfoEntry[];
  customerRecords: Record<string, unknown>;
}

/** Stage 2: requested entries from the Information Merge Page, by the info_ids Stage 1 linked. */
export function requestedInfo(entries: MergeInfoEntry[], ids: string[]): MergeInfoEntry[] {
  const byId = new Map(entries.filter((e) => e.status === "active").map((e) => [e.info_id.trim(), e]));
  const out: MergeInfoEntry[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const key = id.trim();
    if (!key || seen.has(key)) continue;
    const found = byId.get(key);
    if (found) { seen.add(key); out.push(found); }
  }
  return out;
}

export interface UnifiedMergeItem {
  اسم_المعلومة: string;
  معرف_المعلومة: string;
  قيمة_المعلومة: string;
  ضوابط_الاستخدام: {
    متى_تستخدم: string;
    متى_لا_تستخدم: string;
    شروط_وضوابط_الاستخدام: string;
    مع_من_تستخدم: string;
    مع_من_لا_تستخدم: string;
  };
  إعدادات_المعلومة: {
    الأولوية: string;
    الحالة: string;
    طريقة_الحصول: string;
    تاريخ_آخر_تحديث: string;
  };
}

export interface UnifiedMergeSection {
  القسم: string;
  معرف_القسم: string;
  الأقسام_الداخلية: {
    القسم_الداخلي: string;
    معرف_القسم_الداخلي: string;
    المعلومات: UnifiedMergeItem[];
  }[];
}

export interface UnifiedFile {
  الجزء_الأول_بيانات_المنتج: Record<string, unknown>[];
  الجزء_الثاني_بيانات_صفحة_الدمج: UnifiedMergeSection[];
  بيانات_طلب_العميل: Record<string, unknown>;
  نتائج_المرحلة_الأولى: Record<string, string>;
}

const val = (s: string) => s.trim() || UNSET;

/** Stage 3: one file — part 1 products as-is, part 2 section → subsection → info → value + usage rules + settings. */
export function mergeFile(f: Stage2File, labels: Record<string, string>): UnifiedFile {
  const sections = new Map<string, { name: string; id: string; subs: Map<string, { name: string; id: string; items: UnifiedMergeItem[] }> }>();
  for (const i of f.info) {
    const secKey = `${i.section_id.trim()}::${i.section_name.trim()}`;
    let sec = sections.get(secKey);
    if (!sec) { sec = { name: val(i.section_name), id: val(i.section_id), subs: new Map() }; sections.set(secKey, sec); }
    const subName = val(i.subsection_name);
    const subId = val(i.subsection_id);
    const subKey = `${subId}::${subName}`;
    let sub = sec.subs.get(subKey);
    if (!sub) { sub = { name: subName, id: subId, items: [] }; sec.subs.set(subKey, sub); }
    sub.items.push({
      اسم_المعلومة: val(i.info_name),
      معرف_المعلومة: val(i.info_id),
      قيمة_المعلومة: i.info_value.trim(),
      ضوابط_الاستخدام: {
        متى_تستخدم: val(i.use_when),
        متى_لا_تستخدم: val(i.do_not_use_when),
        شروط_وضوابط_الاستخدام: val(i.usage_conditions),
        مع_من_تستخدم: val(i.use_with_whom),
        مع_من_لا_تستخدم: val(i.do_not_use_with_whom),
      },
      إعدادات_المعلومة: {
        الأولوية: val(i.priority),
        الحالة: i.status === "active" ? "نشطة" : "غير نشطة",
        طريقة_الحصول: val(i.source_method),
        تاريخ_آخر_تحديث: val(i.updated_at),
      },
    });
  }
  return {
    الجزء_الأول_بيانات_المنتج: f.products,
    الجزء_الثاني_بيانات_صفحة_الدمج: [...sections.values()].map((s) => ({
      القسم: s.name,
      معرف_القسم: s.id,
      الأقسام_الداخلية: [...s.subs.values()].map((sub) => ({
        القسم_الداخلي: sub.name,
        معرف_القسم_الداخلي: sub.id,
        المعلومات: sub.items,
      })),
    })),
    بيانات_طلب_العميل: f.customerRecords,
    نتائج_المرحلة_الأولى: Object.fromEntries(Object.entries(f.stage1.elements).map(([k, v]) => [labels[k] ?? k, v])),
  };
}
