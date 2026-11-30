// Fills empty operational fields on existing architecture nodes from the shared content file.
// Only empty fields are written, so text the owner already edited is never overwritten.
// Run: bun scripts/backfill-architecture-nodes.ts          (add --dry to preview)
import { createClient } from "@supabase/supabase-js";
import { nodeContent } from "../src/core/architecture/content";
import { SEED_NODES } from "../src/core/architecture/seed";

const url = process.env["SUPABASE_URL"]; const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required");
const dry = process.argv.includes("--dry");
const db = createClient(url, key, { auth: { persistSession: false } });
const FIELDS = ["philosophy", "description", "ai_objective", "ai_instructions", "input_format", "output_format"] as const;
const empty = (v: unknown) => v == null || (typeof v === "string" && !v.trim()) || (typeof v === "object" && !Object.keys(v as object).length);
const seed = new Map(SEED_NODES.map((n) => [n.code, n]));

const { data: rows, error } = await db.from("architecture_nodes").select(`id, node_code, node_name, node_type, execution_type, ${FIELDS.join(", ")}`);
if (error) throw new Error(error.message);
let updated = 0, untouched = 0;
for (const r of (rows ?? []) as any[]) {
  // Content follows the node as it is now (its own name and execution type), falling back to the seed definition.
  const s = seed.get(r.node_code);
  const c = nodeContent({ code: r.node_code, name: r.node_name ?? s?.name ?? r.node_code, type: r.node_type ?? s?.type ?? "تنفيذ", exec: r.execution_type ?? s?.exec ?? "Code" }) as unknown as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const f of FIELDS) if (empty(r[f]) && !empty(c[f])) patch[f] = c[f];
  if (!Object.keys(patch).length) { untouched++; continue; }
  if (!dry) { const u = await db.from("architecture_nodes").update(patch).eq("id", r.id); if (u.error) throw new Error(`${r.node_code}: ${u.error.message}`); }
  updated++;
}
const left = await db.from("architecture_nodes").select("id", { count: "exact", head: true }).is("philosophy", null);
console.log(JSON.stringify({ dry, total: rows?.length ?? 0, updated, untouched, philosophy_null_after: left.count }));
