// Owner-rule gate (pure). The writer reports, per guidance card it received, whether the card applies and what it
// requires before answering. The system only executes that report: a precondition counts as satisfied only when the
// writer quotes the customer's own words and those words really appear in what the customer wrote.
import { normalizeSituation } from "@/core/guidance";

export interface CardCheck { card: string; applies: boolean; precondition: string; satisfied: boolean; evidence: string }

const arr = (v: unknown) => (Array.isArray(v) ? v : []);
/** Template echoes ("Arabic…", "<…>", "empty") are not real preconditions. */
const PLACEHOLDER = /arabic|empty|<|>/i;

/** Keeps only checks for cards the writer was actually given. */
export function parseCardChecks(v: unknown, ids: string[]): CardCheck[] {
  return arr(v).filter((x): x is Record<string, unknown> => !!x && typeof x === "object").map((x) => ({
    card: String(x["card"] ?? "").replace(/^guidance:/, ""), applies: x["applies"] === true,
    precondition: String(x["precondition"] ?? "").trim().slice(0, 300), satisfied: x["satisfied"] === true, evidence: String(x["evidence"] ?? "").trim().slice(0, 200),
  })).filter((x) => ids.includes(x.card));
}

/** Preconditions of applicable cards not yet met by the customer's own words (deduped, max 3). */
export function unmetCardPreconditions(checks: CardCheck[], customerTexts: string[]): string[] {
  const said = normalizeSituation(customerTexts.join(" \n "));
  const met = (c: CardCheck) => { const e = normalizeSituation(c.evidence); return c.satisfied && !!e && !PLACEHOLDER.test(c.evidence) && said.includes(e); };
  const out = checks.filter((c) => c.applies && c.precondition && !PLACEHOLDER.test(c.precondition) && !met(c)).map((c) => c.precondition);
  return [...new Set(out)].slice(0, 3);
}
