import { SEED_CONNECTIONS, SEED_FIELDS, SEED_FIELD_CONSUMERS, SEED_FIELD_PRODUCERS, SEED_LINES, SEED_NODES, SEED_NODE_SOURCES, SEED_PATHS, SEED_SOURCES, SEED_STAGES } from "@/core/architecture/seed";
import { nodeContent } from "@/core/architecture/content";

const STAGE_COL: Record<string, number> = { A: 0, B: 1, C: 2, D: 2, E: 2, F: 2, G: 3, H: 4, K: 5, U: 6 };

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

/** Creates the first draft version for a workspace from the seed (RLS client, member only). */
export async function seedArchitecture(db: any, ws: string, userId: string): Promise<string> {
  const v = must<any>(await db.from("architecture_versions").insert({ workspace_id: ws, name: "المعمارية الأولية", version_number: 1, status: "draft", created_by: userId,
    description: "النسخة الأولى من معمارية الرد الآلي — مسودة غير معتمدة" }).select("id").single());
  const base = { workspace_id: ws, architecture_version_id: v.id };
  const stages = must<any[]>(await db.from("architecture_stages").insert(SEED_STAGES.map((s, i) => ({ ...base, stage_code: s.code, stage_name: s.name, description: s.description, order_index: i }))).select("id, stage_code"));
  const S = Object.fromEntries(stages.map((s) => [s.stage_code, s.id]));
  const paths = must<any[]>(await db.from("architecture_paths").insert(SEED_PATHS.map((p, i) => ({ ...base, stage_id: S[p.stage], path_code: p.code, path_name: p.name, description: `يوجه إلى ${p.target}`, order_index: i }))).select("id, path_code"));
  const P = Object.fromEntries(paths.map((p) => [p.path_code, p.id]));
  const lines = must<any[]>(await db.from("architecture_lines").insert(SEED_LINES.map((l, i) => ({ ...base, stage_id: S[l.stage], path_id: P[l.path], line_code: l.code, line_name: l.name, order_index: i }))).select("id, line_code"));
  const L = Object.fromEntries(lines.map((l) => [l.line_code, l.id]));
  const rowInStage: Record<number, number> = {};
  const nodes = must<any[]>(await db.from("architecture_nodes").insert(SEED_NODES.map((n, i) => {
    const col = STAGE_COL[n.stage] ?? 0; const row = (rowInStage[col] = (rowInStage[col] ?? -1) + 1);
    return { ...base, stage_id: S[n.stage], path_id: n.path ? P[n.path] : null, line_id: n.line ? L[n.line] : null, node_code: n.code, node_name: n.name,
      node_type: n.type, execution_type: n.exec, order_index: i, display_settings: { x: col * 260, y: row * 70 }, ...nodeContent(n) };
  })).select("id, node_code"));
  const N = Object.fromEntries(nodes.map((n) => [n.node_code, n.id]));
  const sources = must<any[]>(await db.from("architecture_data_sources").insert(SEED_SOURCES.map((s) => ({ ...base, source_code: s.code, source_name: s.name, source_type: s.type, location_reference: s.location }))).select("id, source_code"));
  const G = Object.fromEntries(sources.map((s) => [s.source_code, s.id]));
  must(await db.from("architecture_data_fields").insert(SEED_FIELDS.map((f, i) => ({ ...base, line_id: L[f.line], field_code: f.code, field_name: f.name, field_category: f.category, data_type: f.dataType, primary_data_source_id: G[f.source], order_index: i }))));
  const inputs = Object.entries(SEED_FIELD_CONSUMERS).flatMap(([node, fs]) => fs.map((f, i) => ({ node_id: N[node], input_code: `${node}-IN-${f}`, input_name: SEED_FIELDS.find((x) => x.code === f)!.name, source_type: "data_field", source_reference: f, order_index: i })));
  if (inputs.length) must(await db.from("architecture_node_inputs").insert(inputs));
  const outputs = Object.entries(SEED_FIELD_PRODUCERS).flatMap(([node, fs]) => fs.map((f, i) => ({ node_id: N[node], output_code: `${node}-OUT-${f}`, output_name: SEED_FIELDS.find((x) => x.code === f)!.name, data_format: f, order_index: i })));
  if (outputs.length) must(await db.from("architecture_node_outputs").insert(outputs));
  const links = Object.entries(SEED_NODE_SOURCES).flatMap(([node, gs]) => gs.map((g) => ({ node_id: N[node], data_source_id: G[g] })));
  must(await db.from("architecture_node_data_sources").insert(links));
  must(await db.from("architecture_connections").insert(SEED_CONNECTIONS.map((c, i) => ({ ...base, source_node_id: N[c.from], target_node_id: N[c.to], connection_type: c.type, connection_label: c.label ?? null, order_index: i }))));
  must(await db.from("architecture_change_logs").insert({ architecture_version_id: v.id, entity_type: "version", entity_id: v.id, operation: "create", new_value: { seed: true }, changed_by: userId }));
  return v.id as string;
}
