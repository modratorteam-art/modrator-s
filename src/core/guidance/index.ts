// Guidance Cards engine (pure). Owners describe "when X → do / don't" in plain words;
// this module dedupes situations, detects card conflicts, selects cards for a message,
// plans which data to fetch, and validates the AI's structured decision. No I/O here.
import { parseAttachments } from "@/core/media";

export interface Situation { id: string; name: string }
/**
 * A card = title (the situation that calls for action) · description (what the reply does) · applies to ·
 * don't · status · resolve conflict. `situation_ids` links the title to its saved situation for detection.
 */
export interface GuidanceCard {
  id: string;
  title: string;
  situation_ids: string[];
  item_ids: string[]; // empty = general (عام)
  description: string;
  dont_text: string;
  resolve_text: string | null;
  status?: string;
  do_media?: unknown; // attachments under the description
  dont_media?: unknown;
}

// ---------- Situations ----------
/** Normalizes Arabic wording so trivial spelling/diacritic differences don't create duplicates. */
export function normalizeSituation(name: string): string {
  return name
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "") // diacritics + tatweel
    .replace(/[إأآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .toLowerCase()
    .split(/\s+/).filter(Boolean)
    .map((w) => (w.length > 3 && w.startsWith("ال") ? w.slice(2) : w))
    .join(" ");
}
export function findDuplicateSituation(name: string, existing: Situation[]): Situation | null {
  const n = normalizeSituation(name);
  return n ? existing.find((s) => normalizeSituation(s.name) === n) ?? null : null;
}

// Filler words that change wording but not meaning ("يسأل عن السعر" = "يسأل السعر").
const FILLER = new Set(["عن", "علي", "في", "من", "ان", "اذا", "لو", "لما", "انه", "بان", "هو", "هي", "يعني", "بقي", "ده", "دا", "دي", "و"]);
// Dialect: "و" conjunction, Egyptian present "بـ" (بيسأل = يسأل) and future "هـ"/"ح" (هيسأل = يسأل).
const stem = (w: string) => {
  if (w.length > 3 && w.startsWith("و")) w = w.slice(1);
  if (w.length > 3 && /^[بهح][يتنا]/.test(w)) w = w.slice(1);
  return w;
};
const core = (n: string) => n.split(" ").map(stem).filter((w) => !FILLER.has(w));

/** Links a detected situation to a saved one: exact wording first, then same words ignoring fillers, then strong word overlap. */
export function matchSituation(name: string, existing: Situation[]): Situation | null {
  const exact = findDuplicateSituation(name, existing);
  if (exact) return exact;
  const a = core(normalizeSituation(name));
  if (!a.length) return null;
  let best: Situation | null = null, bestScore = 0;
  for (const s of existing) {
    const b = core(normalizeSituation(s.name));
    if (!b.length) continue;
    const sa = new Set(a), sb = new Set(b);
    const inter = [...sa].filter((w) => sb.has(w)).length;
    const score = inter / new Set([...sa, ...sb]).size;
    if (score > bestScore) { bestScore = score; best = s; }
  }
  return bestScore >= 0.75 ? best : null;
}

// ---------- Conflicts ----------
const lines = (t: string) => t.split(/\n|،|,|؛|;|\./).map(normalizeSituation).filter((l) => l.length >= 3);
const isGeneral = (c: GuidanceCard) => c.item_ids.length === 0;
export function scopesOverlap(a: GuidanceCard, b: GuidanceCard) {
  return isGeneral(a) || isGeneral(b) || a.item_ids.some((i) => b.item_ids.includes(i));
}
const shareSituation = (a: GuidanceCard, b: GuidanceCard) => a.situation_ids.some((s) => b.situation_ids.includes(s)) || (!!a.title.trim() && normalizeSituation(a.title) === normalizeSituation(b.title));
/** "Do X" in one card vs "don't X" in the other (meaning-level match on normalized phrases). */
export function contradicts(a: GuidanceCard, b: GuidanceCard): string | null {
  const hit = (doT: string, dontT: string) => {
    for (const d of lines(doT)) for (const n of lines(dontT)) if (d === n || d.includes(n) || n.includes(d)) return d;
    return null;
  };
  const forbidden = (x: GuidanceCard, y: GuidanceCard) => parseAttachments(x.do_media).find((a) => parseAttachments(y.dont_media).some((b) => b.path === a.path));
  const media = forbidden(a, b) ?? forbidden(b, a);
  return hit(a.description, b.dont_text) ?? hit(b.description, a.dont_text) ?? (media ? "إرسال نفس المرفق الممنوع" : null);
}

export type ConflictLevel = "confirmed" | "possible";
export interface CardConflict { level: ConflictLevel; otherId: string; reason: string }

/**
 * Compares a card with the others. Confirmed = same scope level, shared situation, direct do/don't contradiction,
 * and no resolution text → saving is blocked. Specific-vs-general contradictions are allowed (specific wins) but warned.
 * Shared situation + overlapping scope without contradiction → complementary (combined), no warning.
 */
export function detectConflicts(card: GuidanceCard, others: GuidanceCard[]): CardConflict[] {
  const out: CardConflict[] = [];
  for (const o of others) {
    if (o.id === card.id || o.status === "archived") continue;
    if (!shareSituation(card, o) || !scopesOverlap(card, o)) continue;
    const c = contradicts(card, o);
    if (!c) continue;
    const levelDiff = isGeneral(card) !== isGeneral(o);
    const resolved = Boolean(card.resolve_text?.trim() || o.resolve_text?.trim());
    if (levelDiff) out.push({ level: "possible", otherId: o.id, reason: `تعارض مع بطاقة ${isGeneral(o) ? "عامة" : "خاصة"} في «${c}» — سيُطبق التوجيه الخاص على الخدمة/المنتج المحدد` });
    else if (resolved) out.push({ level: "possible", otherId: o.id, reason: `تعارض في «${c}» — راجع أن «فك التعارض» يحسمه بوضوح` });
    else out.push({ level: "confirmed", otherId: o.id, reason: `تعارض مؤكد: بطاقة تقول افعل وأخرى تقول لا تفعل «${c}» لنفس الحالة ونفس النطاق` });
  }
  return out;
}
export const canSave = (conflicts: CardConflict[]) => !conflicts.some((c) => c.level === "confirmed");

// ---------- Situation resolution ----------
/** Links the AI's detected situations to saved ones: by id first, then by meaning-tolerant wording match. Deduped. */
export function resolveSituations(raw: { id?: string | null; name: string; explicit: boolean }[], saved: Situation[]): DetectedSituation[] {
  const out = new Map<string, boolean>();
  for (const r of raw) {
    const s = (r.id && saved.find((x) => x.id === r.id)) || matchSituation(r.name, saved);
    if (s) out.set(s.id, (out.get(s.id) ?? false) || r.explicit);
  }
  return [...out].map(([id, explicit]) => ({ id, explicit }));
}

// ---------- Current item (service/product) tracking ----------
/**
 * The conversation's current item is re-evaluated every message: a confidently detected known item replaces it
 * (customer moved to another service); otherwise the previous item is kept. Unknown ids are ignored (never invented).
 */
export function resolveCurrentItem(previous: string | null, proposed: string | null | undefined, known: string[]): { itemId: string | null; changed: boolean } {
  // Sticky link: once a conversation has an item it is kept (even for general questions) until another known item appears.
  if (proposed && known.includes(proposed) && proposed !== previous) return { itemId: proposed, changed: true };
  const kept = previous && (known.length === 0 || known.includes(previous)) ? previous : null;
  // Only one active item: there is nothing to ask — it is the conversation's item from the first message.
  if (!kept && known.length === 1) return { itemId: known[0]!, changed: true };
  return { itemId: kept, changed: false };
}

/** Prices are only answerable for an identified item; otherwise ask which one (never borrow another item's price).
 * With a single active item there is nothing to clarify. */
export function priceNeedsItem(needs: DataNeed[], itemId: string | null, activeItems?: number): string | null {
  return needs.includes("prices") && !itemId && activeItems !== 1 ? "الخدمة/المنتج المقصود بالسعر" : null;
}

// ---------- Selection ----------
export interface DetectedSituation { id: string; explicit: boolean } // explicit = customer stated/did it
/** Priority of a card for this message: specific > general. */
const priority = (c: GuidanceCard) => (isGeneral(c) ? 0 : 1);
const sameInstruction = (a: GuidanceCard, b: GuidanceCard) =>
  normalizeSituation(a.description) === normalizeSituation(b.description) && normalizeSituation(a.dont_text) === normalizeSituation(b.dont_text) && normalizeSituation(a.resolve_text ?? "") === normalizeSituation(b.resolve_text ?? "") &&
  JSON.stringify(parseAttachments(a.do_media).map((x) => x.path).sort()) === JSON.stringify(parseAttachments(b.do_media).map((x) => x.path).sort()) &&
  JSON.stringify(parseAttachments(a.dont_media).map((x) => x.path).sort()) === JSON.stringify(parseAttachments(b.dont_media).map((x) => x.path).sort());
/**
 * Every card whose situation was detected, whose title fits a topic, that was requested, or that has no legacy
 * situation link (title-only) applies (several cards combine into one reply):
 * - scope: general cards always; item cards only for the conversation's current item.
 * - identical instructions are kept once (no repetition).
 * - a general card never blocks a specific one: on contradiction the higher-priority card wins
 *   (specific > general). Equal priority without resolve text → unresolved (escalate).
 * Result is ordered by priority (most specific first).
 */
export function selectCards(cards: GuidanceCard[], detected: DetectedSituation[], itemId: string | null, topics: string[] = [], requested: string[] = []) {
  // A title alone makes a card valid: empty situation_ids never drop it. Requested cards always apply.
  const fits = (c: GuidanceCard) => requested.includes(c.id) || c.situation_ids.length === 0 ||
    c.situation_ids.some((s) => detected.some((d) => d.id === s)) || topics.some((name) => matchSituation(name, [{ id: c.id, name: c.title }]) != null);
  const matched = cards.filter((c) => (c.status == null || c.status === "active") &&
    (isGeneral(c) || (itemId != null && c.item_ids.includes(itemId))) && fits(c))
    .sort((a, b) => priority(b) - priority(a));
  const dropped = new Set<string>();
  const duplicates: string[] = [];
  const unresolved: { a: string; b: string; reason: string }[] = [];
  for (let i = 0; i < matched.length; i++) for (let j = i + 1; j < matched.length; j++) {
    const a = matched[i], b = matched[j];
    if (!a || !b) continue;
    if (dropped.has(a.id) || dropped.has(b.id)) continue;
    if (sameInstruction(a, b)) { dropped.add(b.id); duplicates.push(b.id); continue; }
    // Contradictions only count between cards for the same situation/title (same rule as save-time conflicts).
    if (!shareSituation(a, b)) continue;
    const c = contradicts(a, b);
    if (!c) continue;
    if (a.resolve_text?.trim() || b.resolve_text?.trim()) continue; // owner settled it; both go to the writer
    const pa = priority(a), pb = priority(b);
    if (pa !== pb) dropped.add(pa > pb ? b.id : a.id);
    else unresolved.push({ a: a.id, b: b.id, reason: c });
  }
  const overridden = [...dropped].filter((id) => !duplicates.includes(id));
  return { cards: matched.filter((c) => !dropped.has(c.id)), overridden, duplicates, unresolved };
}

// ---------- Data planning + processing path ----------
export const DATA_NEEDS = ["operation_status", "prices", "item_details", "policies", "none"] as const;
export type DataNeed = (typeof DATA_NEEDS)[number];
export function cleanNeeds(v: unknown): DataNeed[] {
  const a = Array.isArray(v) ? v.map(String).filter((x): x is DataNeed => (DATA_NEEDS as readonly string[]).includes(x)) : [];
  return a.includes("none") && a.length > 1 ? a.filter((x) => x !== "none") : a;
}
const SMALL_TALK = ["greeting", "goodbye"];
export type ProcessingPath = "no_data" | "single_call" | "analyze_fetch_compose";
/** Chooses how much work a message needs; the reason is logged with every decision. */
export function choosePath(a: { intent: string | null; needs: DataNeed[]; dataAlreadyLoaded: boolean }): { path: ProcessingPath; reason: string } {
  if ((a.intent && SMALL_TALK.includes(a.intent)) && (a.needs.length === 0 || a.needs.every((n) => n === "none")))
    return { path: "no_data", reason: "تحية/ختام بلا حاجة لبيانات — لا استعلامات" };
  if (a.needs.length === 0 || a.needs.every((n) => n === "none")) return { path: "single_call", reason: "لا يحتاج بيانات إضافية" };
  if (a.dataAlreadyLoaded) return { path: "single_call", reason: "البيانات المطلوبة محمّلة بالفعل" };
  return { path: "analyze_fetch_compose", reason: `يحتاج جلب: ${a.needs.join("، ")}` };
}
/** Source kinds allowed for the given needs (fewer queries, nothing unrelated). */
export function sourceKindsFor(path: ProcessingPath, needs: DataNeed[]): Set<string> {
  if (path === "no_data") return new Set();
  // Needs choose processing effort, not additional truth authorities.
  // Product/service page + the customer's own records. Manual learning and legacy tables are never sources.
  return new Set(["item", "variant", "customer"]);
}

// ---------- General vs current-message intent ----------
/** The conversation topic only changes when the customer clearly moves to a new subject. */
export function resolveGeneralIntent(previous: string | null, proposed: string | null, topicChanged: boolean): string | null {
  if (!previous) return proposed;
  if (topicChanged && proposed) return proposed;
  return previous;
}

// ---------- Decision validation ----------
export const ALLOWED_ACTIONS = ["reply", "ask_info", "handoff"] as const;
export type DecisionAction = (typeof ALLOWED_ACTIONS)[number];
export interface Decision { action: DecisionAction; reason: string | null }
/**
 * System-side check before executing: only registered actions; unresolved conflicts, missing/failed data
 * or unsupported requests become a handoff. Free text from the AI never triggers anything else.
 */
export function validateDecision(raw: { action?: unknown; reason?: unknown }, ctx: { unresolved: number; dataFailed: boolean; missingRequired: boolean }): Decision {
  const reason = typeof raw.reason === "string" && raw.reason.trim() ? raw.reason.trim() : null;
  if (ctx.unresolved > 0) return { action: "handoff", reason: "تعارض غير محسوم بين بطاقات التوجيه" };
  if (ctx.dataFailed) return { action: "handoff", reason: "تعذر جلب البيانات اللازمة" };
  const a = (ALLOWED_ACTIONS as readonly string[]).includes(String(raw.action)) ? (raw.action as DecisionAction) : "handoff";
  if (a === "reply" && ctx.missingRequired) return { action: "ask_info", reason: reason ?? "بيانات ناقصة" };
  return { action: a, reason: a === "handoff" && !reason ? "إجراء غير مسجل أو غير مصرح به" : reason };
}

/** Requested cards reach Stage 2 intact; the writer, not legacy situation filtering, evaluates their applicability. */
export function guidanceForPrompt(cards: GuidanceCard[]) {
  return cards.map((c) => {
    const description = [c.description, parseAttachments(c.do_media).length ? "مرفقات الوصف المعتمدة سترسل مع الإجابة (صور/صوت)، لا تدّعِ معرفة محتواها من اسم الملف." : ""].filter(Boolean).join("\n");
    const dont = [c.dont_text, parseAttachments(c.dont_media).length ? "لا ترسل مرفقات لا تفعل." : ""].filter(Boolean).join("\n");
    return { id: c.id, title: c.title, scope: isGeneral(c) ? "عام" : "خاص", item_ids: c.item_ids, description, dont, resolve: c.resolve_text };
  });
}
