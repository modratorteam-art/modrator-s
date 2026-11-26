// Reads the latest push to the project's GitHub repository (any source: Lovable or external tools).
// The repository is found automatically: the most recently pushed repo of the connected GitHub account
// whose `supabase/config.toml` carries this project's backend id, so moving the code needs no settings.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  detectSource, fingerprintMatches, latestTime, orderCandidates, projectIdFrom, type RepoUpdate,
} from "./repo-update";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/github";
const REDETECT_MS = 5 * 60_000; // re-check which repo holds the code, so a move is picked up within minutes
const MAX_CANDIDATES = 20;

let detected: { repo: string; at: number } | null = null;

export const getRepoUpdate = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<{ update: RepoUpdate | null; error?: string }> => {
    const lovableKey = process.env["LOVABLE_API_KEY"];
    const githubKey = process.env["GITHUB_API_KEY"];
    if (!lovableKey || !githubKey) return { update: null, error: "GitHub غير مربوط" };
    const projectId = projectIdFrom(
      process.env["SUPABASE_PROJECT_ID"] || import.meta.env["VITE_SUPABASE_PROJECT_ID"],
      process.env["SUPABASE_URL"] || import.meta.env["VITE_SUPABASE_URL"],
    );
    if (!projectId) return { update: null, error: "تعذر تحديد المشروع" };
    const headers = {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": githubKey,
    };
    const get = async (path: string, optional = false) => {
      const res = await fetch(`${GATEWAY_URL}/${path}`, { headers });
      if (!res.ok) {
        const body = await res.text();
        if (optional && res.status === 404) return null;
        console.error(`GitHub request failed [${res.status}]: ${body}`);
        throw new Error(`GitHub [${res.status}]`);
      }
      return res.json() as Promise<any>;
    };
    const findRepo = async (): Promise<string | null> => {
      const repos = await get("user/repos?sort=pushed&per_page=100&affiliation=owner,collaborator,organization_member");
      for (const r of orderCandidates(repos).slice(0, MAX_CANDIDATES)) {
        const file = await get(`repos/${r.full_name}/contents/supabase/config.toml`, true).catch(() => null);
        if (!file?.content) continue;
        const text = atob(String(file.content).replace(/\s/g, ""));
        if (fingerprintMatches(text, projectId)) return r.full_name;
      }
      return null;
    };
    try {
      if (!detected || Date.now() - detected.at > REDETECT_MS) {
        const repo = await findRepo();
        detected = repo ? { repo, at: Date.now() } : null;
      }
      if (!detected) return { update: null, error: "لم يُعثر على مستودع المشروع" };
      const repo = detected.repo;
      const [meta, commits] = await Promise.all([get(`repos/${repo}`), get(`repos/${repo}/commits?per_page=1`)]);
      const c = Array.isArray(commits) ? commits[0] : null;
      const at = latestTime(meta?.pushed_at, c?.commit?.committer?.date);
      if (!at) return { update: null };
      const source = detectSource([c?.commit?.author?.name, c?.commit?.committer?.name, c?.author?.login, c?.committer?.login]);
      return { update: { at, source, repo } };
    } catch (e) {
      detected = null;
      return { update: null, error: e instanceof Error ? e.message : "تعذر القراءة" };
    }
  });
