// Evidence trail for one engine reply (pure, tested in inquiry.test.ts).
// Separates four facts about every source: it exists in the store → it was retrieved → it reached the AI → it was cited.
// The engine only *logs* through the helpers below; nothing here influences a decision.

/** Bare entity id from a prompt source id ("guidance:abc" → "abc", "item:abc:k1" → "abc", "abc" → "abc"). */
export function refId(id: string): string {
  const parts = id.split(":");
  return parts.length > 1 && parts[1] ? parts[1] : id;
}

/** Log-only: exactly which sources and cards were handed to the AI writer on its final call. */
export function aiInputLog(sources: { id: string }[], guidance: { id: string }[]): { source_ids: string[]; card_ids: string[] } {
  return { source_ids: [...new Set(sources.map((s) => s.id))], card_ids: [...new Set(guidance.map((g) => g.id))] };
}

export type CitationBasis = "ai_cited" | "inferred_numbers" | "none";
/** Log-only: what the AI itself cited, and whether the reply's stored sources came from that citation or from number matching. */
export function citationLog(cited: string[], used: { id: string }[]): { cited: string[]; citation_basis: CitationBasis } {
  const c = [...new Set(cited.filter((x) => typeof x === "string" && x.trim()))];
  return { cited: c, citation_basis: c.length ? "ai_cited" : used.length ? "inferred_numbers" : "none" };
}

/** Log-only: whether the AI writer was called at all, and the system rule that stopped it before the call. */
export function preAiGateLog(generate: boolean, mode: string, reason: string | null | undefined): { ai_called: boolean; pre_ai_gate: { mode: string; reason: string | null } | null } {
  return { ai_called: generate, pre_ai_gate: generate ? null : { mode, reason: reason ?? null } };
}

export type StoreSource = { id: string; title: string | null; kind: "card" | "item" | "variant" | "policy" | "offer"; status: string | null };
/** yes/no = proven by the log; inferred = only guessed by number matching; unknown = this reply predates the log. */
export type Proof = "yes" | "no" | "inferred" | "unknown";
export type SourceLevel = "exists_only" | "requested" | "retrieved" | "reached_ai" | "cited";
export type SourceTrace = {
  id: string; title: string | null; kind: StoreSource["kind"] | "other"; store_status: string | null; exists_in_store: boolean;
  requested: boolean; retrieved: Proof; reached_ai: Proof; cited: Proof; level: SourceLevel; note: string;
};

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : null);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);
const ids = (v: unknown) => arr(v).filter((x): x is string => typeof x === "string").map(refId);

const NOTE: Record<SourceLevel, string> = {
  exists_only: "موجود في بيانات المتجر بس ما اتطلبش ولا وصل للذكاء الاصطناعي في الرد ده",
  requested: "المحرك طلبه بس النظام ما رجّعوش (اترفض أو مش موجود أو متوقف)",
  retrieved: "النظام لقاه، بس مفيش دليل مسجل إنه اتقدم للذكاء الاصطناعي",
  reached_ai: "وصل للذكاء الاصطناعي، بس مفيش دليل إنه استخدمه في القرار",
  cited: "الذكاء الاصطناعي استشهد بيه صراحة في رده",
};

/**
 * Per-source evidence ladder for one logged reply. `store` = the account's current cards/items/policies/offers;
 * cards that exist but never reached the AI are listed too (capped) so "it exists ≠ it was used" stays explicit.
 */
export function traceSources(
  d: { data_status?: unknown; card_ids?: unknown } | null,
  draftSources: unknown,
  store: StoreSource[],
  maxUntouched = 40,
): { logged: { ai_input: boolean; citations: boolean }; entries: SourceTrace[] } {
  const ds = obj(d?.data_status) ?? {};
  const ts = obj(ds["two_stage"]) ?? {};
  const plan = obj(ts["plan"]);
  const requested = new Set(arr(plan?.["data_requests"]).map((r) => obj(r)?.["entity_id"]).filter((x): x is string => typeof x === "string"));
  const retrievedRows = arr(ts["retrieved"]).map(obj).filter((x): x is Record<string, unknown> => !!x);
  const retrieved = new Set(retrievedRows.filter((r) => r["status"] === "success" && typeof r["entity_id"] === "string").map((r) => r["entity_id"] as string));
  const retrievedFailed = new Set(retrievedRows.filter((r) => r["status"] !== "success" && typeof r["entity_id"] === "string").map((r) => r["entity_id"] as string));
  const aiInput = obj(ts["ai_input"]);
  const reached = aiInput ? new Set([...ids(aiInput["source_ids"]), ...ids(aiInput["card_ids"])]) : null;
  // Cards handed to the writer are also on the decision row (card_ids) even for replies logged before ai_input existed.
  const aiCalled = ts["ai_called"] === true || !!obj(ts["raw_ai"]);
  const cardRow = aiCalled ? new Set(ids(d?.card_ids)) : null;
  const basis = typeof ts["citation_basis"] === "string" ? ts["citation_basis"] as CitationBasis : null;
  const cited = basis ? new Set(ids(ts["cited"])) : null;
  const stored = new Set(arr(draftSources).map((s) => obj(s)?.["id"]).filter((x): x is string => typeof x === "string").map(refId));

  const byId = new Map(store.map((s) => [s.id, s]));
  const touched = new Set<string>([...requested, ...retrieved, ...retrievedFailed, ...(reached ?? []), ...(cardRow ?? []), ...(cited ?? []), ...stored]);
  const entry = (id: string): SourceTrace => {
    const s = byId.get(id);
    const r: Proof = retrieved.has(id) ? "yes" : retrievedRows.length || plan ? "no" : "unknown";
    const reachedAi: Proof = reached ? (reached.has(id) ? "yes" : "no") : ts["ai_called"] === false ? "no" : cardRow && (s?.kind === "card" || cardRow.has(id)) ? (cardRow.has(id) ? "yes" : "no") : "unknown";
    const c: Proof = cited ? (cited.has(id) ? "yes" : basis === "inferred_numbers" && stored.has(id) ? "inferred" : "no") : "unknown";
    const level: SourceLevel = c === "yes" ? "cited" : reachedAi === "yes" ? "reached_ai" : r === "yes" ? "retrieved" : requested.has(id) ? "requested" : "exists_only";
    const extra = c === "inferred" ? " (الربط بالرد استنتاج من تطابق الأرقام مش استشهاد صريح)" : c === "unknown" && level === "reached_ai" ? " (الاستشهاد غير مسجل لهذا الرد)" : "";
    return { id, title: s?.title ?? null, kind: s?.kind ?? "other", store_status: s?.status ?? null, exists_in_store: !!s, requested: requested.has(id), retrieved: r, reached_ai: reachedAi, cited: c, level,
      note: (s ? NOTE[level] : "مش موجود في بيانات المتجر الحالية (ممكن اتمسح أو ده سجل عام)") + extra };
  };
  const entries = [...touched].map(entry);
  // Store cards the AI never saw: the "exists but did not reach" case, stated explicitly.
  if (reached || cardRow) {
    for (const s of store.filter((x) => x.kind === "card" && !touched.has(x.id)).slice(0, maxUntouched)) entries.push(entry(s.id));
  }
  return { logged: { ai_input: !!aiInput, citations: !!basis }, entries };
}
