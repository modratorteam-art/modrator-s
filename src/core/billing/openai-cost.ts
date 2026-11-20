// Pure computation of actual OpenAI per-1M-token cost from organization Costs + Completions Usage data.
// Rules: cost and tokens always come from the SAME window; input and output are never split by assumption —
// they are taken from the Costs API line items ("<model>, input" / "<model>, cached input" / "<model>, output");
// a model is approved only when both sides have real cost AND real tokens. Anything else is reported, not guessed.

export interface Window { start: number; end: number } // unix seconds, [start, end)

/** Last `days` COMPLETE UTC days, ending one day before today (cost data can lag up to ~24h). */
export function syncWindow(now: Date, days = 7): Window {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const end = today - 86400_000;
  return { start: (end - days * 86400_000) / 1000, end: end / 1000 };
}

export interface CostLine { lineItem: string; usd: number; start: number; end: number }
export interface UsageLine { model: string; input: number; cachedInput: number; output: number; start: number; end: number }

export function parseCostPage(json: any): CostLine[] {
  const out: CostLine[] = [];
  for (const b of json?.data ?? []) for (const r of b?.results ?? []) {
    const v = Number(r?.amount?.value);
    if (!Number.isFinite(v)) continue;
    if (String(r?.amount?.currency ?? "usd").toLowerCase() !== "usd") continue;
    out.push({ lineItem: String(r?.line_item ?? ""), usd: v, start: Number(b.start_time), end: Number(b.end_time) });
  }
  return out;
}

export function parseUsagePage(json: any): UsageLine[] {
  const out: UsageLine[] = [];
  for (const b of json?.data ?? []) for (const r of b?.results ?? []) {
    if (!r?.model) continue;
    out.push({ model: String(r.model), input: Number(r.input_tokens ?? 0), cachedInput: Number(r.input_cached_tokens ?? 0), output: Number(r.output_tokens ?? 0), start: Number(b.start_time), end: Number(b.end_time) });
  }
  return out;
}

/** "gpt-4o-2024-08-06, cached input" → { model, kind } */
export function splitLineItem(li: string): { model: string; kind: "input" | "output" | "other" } {
  const i = li.lastIndexOf(",");
  if (i < 0) return { model: li.trim(), kind: "other" };
  const t = li.slice(i + 1).trim().toLowerCase();
  const kind = t === "input" || t === "cached input" ? "input" : t === "output" ? "output" : "other";
  return { model: li.slice(0, i).trim(), kind };
}

export interface ModelCost {
  model: string; inputTokens: number; cachedInputTokens: number; outputTokens: number;
  inputCostUsd: number; outputCostUsd: number; inputUsdPerM: number | null; outputUsdPerM: number | null;
  valid: boolean; issues: string[];
}
export interface CostReport { window: Window; models: ModelCost[]; unattributed: { lineItem: string; usd: number }[]; issues: string[] }

const inWin = (w: Window, s: number, e: number) => s >= w.start && e <= w.end;

export function computeModelCosts(w: Window, costs: CostLine[], usage: UsageLine[]): CostReport {
  const issues: string[] = [];
  const outside = costs.filter((c) => !inWin(w, c.start, c.end)).length + usage.filter((u) => !inWin(w, u.start, u.end)).length;
  if (outside) issues.push(`تم تجاهل ${outside} سجلًا خارج فترة المزامنة`);
  const C = costs.filter((c) => inWin(w, c.start, c.end));
  const U = usage.filter((u) => inWin(w, u.start, u.end));
  const tok = new Map<string, { i: number; c: number; o: number }>();
  for (const u of U) { const t = tok.get(u.model) ?? { i: 0, c: 0, o: 0 }; t.i += u.input; t.c += u.cachedInput; t.o += u.output; tok.set(u.model, t); }
  const cost = new Map<string, { i: number; o: number }>();
  const unattributed: { lineItem: string; usd: number }[] = [];
  for (const c of C) {
    const { model, kind } = splitLineItem(c.lineItem);
    if (kind === "other" || !tok.has(model)) { if (c.usd !== 0) unattributed.push({ lineItem: c.lineItem || "(بدون بند)", usd: c.usd }); continue; }
    const x = cost.get(model) ?? { i: 0, o: 0 };
    if (kind === "input") x.i += c.usd; else x.o += c.usd;
    cost.set(model, x);
  }
  const models: ModelCost[] = [...tok.entries()].map(([model, t]) => {
    const x = cost.get(model) ?? { i: 0, o: 0 };
    const mi: string[] = [];
    if (t.i <= 0) mi.push("لا توجد توكنز إدخال");
    if (t.o <= 0) mi.push("لا توجد توكنز إخراج");
    if (x.i <= 0) mi.push("لا توجد تكلفة إدخال مسجلة لهذا النموذج في الفترة");
    if (x.o <= 0) mi.push("لا توجد تكلفة إخراج مسجلة لهذا النموذج في الفترة");
    return {
      model, inputTokens: t.i, cachedInputTokens: t.c, outputTokens: t.o, inputCostUsd: x.i, outputCostUsd: x.o,
      inputUsdPerM: t.i > 0 && x.i > 0 ? (x.i / t.i) * 1_000_000 : null,
      outputUsdPerM: t.o > 0 && x.o > 0 ? (x.o / t.o) * 1_000_000 : null,
      valid: mi.length === 0, issues: mi,
    };
  });
  if (!U.length) issues.push("لا توجد بيانات استهلاك في الفترة");
  if (!C.length) issues.push("لا توجد بيانات تكلفة في الفترة");
  if (unattributed.length) issues.push("توجد تكاليف لا يمكن ربطها بتوكنز نموذج محدد (لم تُحتسب في أي سعر)");
  return { window: w, models, unattributed, issues };
}

/** Rows to approve: each valid model under its own id, plus the configured alias when exactly one dated snapshot matches it. */
export function ratesToApprove(models: ModelCost[], aliases: string[]): { model: string; input: number; output: number; from: string }[] {
  const valid = models.filter((m) => m.valid);
  const out = valid.map((m) => ({ model: m.model, input: m.inputUsdPerM!, output: m.outputUsdPerM!, from: m.model }));
  for (const a of aliases) {
    if (!a || out.some((r) => r.model === a)) continue;
    const re = new RegExp(`^${a.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-\\d{4}-\\d{2}-\\d{2}$`);
    const hits = valid.filter((m) => re.test(m.model));
    if (hits.length === 1) out.push({ model: a, input: hits[0]!.inputUsdPerM!, output: hits[0]!.outputUsdPerM!, from: hits[0]!.model });
  }
  return out;
}

/** Sale price in USD per 1M = cost × (1 + margin/100). */
export function sellUsdPerM(costUsdPerM: number, marginPercent: number): number {
  if (costUsdPerM < 0 || marginPercent < 0) throw new Error("invalid pricing input");
  return costUsdPerM * (1 + marginPercent / 100);
}
