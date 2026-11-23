// Card checks (pure): the writer's own per-card report, kept for the decision log. The system never rewrites a reply from it.

export interface CardCheck { card: string; applies: boolean; precondition: string; satisfied: boolean; evidence: string }

const arr = (v: unknown) => (Array.isArray(v) ? v : []);

/** Keeps only checks for cards the writer was actually given. */
export function parseCardChecks(v: unknown, ids: string[]): CardCheck[] {
  return arr(v).filter((x): x is Record<string, unknown> => !!x && typeof x === "object").map((x) => ({
    card: String(x["card"] ?? "").replace(/^guidance:/, ""), applies: x["applies"] === true,
    precondition: String(x["precondition"] ?? "").trim().slice(0, 300), satisfied: x["satisfied"] === true, evidence: String(x["evidence"] ?? "").trim().slice(0, 200),
  })).filter((x) => ids.includes(x.card));
}
