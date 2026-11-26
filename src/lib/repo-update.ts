// Pure helpers for the sidebar "last update" line (latest push to the GitHub repository).
export type RepoUpdateSource = "lovable" | "external";

export interface RepoUpdate {
  at: string; // ISO time of the latest push
  source: RepoUpdateSource;
  repo?: string; // detected repository (owner/name)
}

const LOVABLE_MARKERS = ["gpt-engineer-app[bot]", "lovable-dev[bot]", "lovable[bot]"];

/** A commit authored or committed by Lovable's bots counts as a Lovable update; anything else is external. */
export function detectSource(names: Array<string | null | undefined>): RepoUpdateSource {
  return names.some((n) => !!n && LOVABLE_MARKERS.includes(n.toLowerCase())) ? "lovable" : "external";
}

/** The newest of the repository push time and the latest commit time (minute precision is applied when shown). */
export function latestTime(...times: Array<string | null | undefined>): string | null {
  const valid = times.filter((t): t is string => !!t && !Number.isNaN(Date.parse(t)));
  if (!valid.length) return null;
  return valid.reduce((a, b) => (Date.parse(b) > Date.parse(a) ? b : a));
}

/** "آخر تحديث" text to the minute, in the viewer's local time. */
export function formatUpdateTime(iso: string, locale = "ar-EG", timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(iso));
}

export interface RepoCandidate {
  full_name: string;
  pushed_at?: string | null;
  archived?: boolean;
}

/** Repositories worth checking for this project's code, most recently pushed first. */
export function orderCandidates(repos: unknown): RepoCandidate[] {
  if (!Array.isArray(repos)) return [];
  return (repos as RepoCandidate[])
    .filter((r) => !!r && typeof r.full_name === "string" && !r.archived)
    .sort((a, b) => (Date.parse(b.pushed_at ?? "") || 0) - (Date.parse(a.pushed_at ?? "") || 0));
}

/** The project's own backend id, written in `supabase/config.toml`, identifies its code in any repository. */
export function fingerprintMatches(configText: string, projectId: string): boolean {
  const m = /project_id\s*=\s*"([^"]+)"/.exec(configText);
  return !!projectId && m?.[1] === projectId;
}

/** Backend id from the configured id, else from the backend URL host. */
export function projectIdFrom(id?: string | null, url?: string | null): string | null {
  if (id) return id;
  const m = url ? /^https?:\/\/([a-z0-9]+)\.supabase\.co/i.exec(url) : null;
  return m?.[1] ?? null;
}
