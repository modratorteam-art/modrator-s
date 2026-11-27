import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { INFO_FIELDS, indexOf, parseClassified, buildMatchFile, parseDecisions, type InfoItem } from "@/core/cards/pipeline";
import { mergeAttachments } from "@/core/engine/media";
import { executeDecision, type ExecutionResult, type ExecutionStore } from "@/core/cards/execution";
import { subsectionId } from "@/core/cards/identifiers";

type DB = SupabaseClient<Database>;
type Run = Database["public"]["Tables"]["card_processing_runs"]["Row"];
const json = (v: unknown): Json => JSON.parse(JSON.stringify(v)) as Json;
const fields = (item: InfoItem) => Object.fromEntries(INFO_FIELDS.map((f) => [f, item[f]])) as Record<(typeof INFO_FIELDS)[number], string>;

export async function runCardProcessing(db: DB, run: Run, prompts: Map<number, string>): Promise<Run> {
  const scope = { workspace_id: run.workspace_id, system: run.system };
  const save = async (patch: Database["public"]["Tables"]["card_processing_runs"]["Update"]) => {
    const r = await db.from("card_processing_runs").update(patch).eq("id", run.id).eq("workspace_id", run.workspace_id).eq("system", run.system).select("*").single();
    if (r.error) throw new Error(r.error.message);
    return r.data;
  };
  try {
    const { billedAiCall } = await import("./billing.server");
    const { understandMessage, draftFinalReply } = await import("@/core/ai/lovable.server");
    const ai = async (stage: number, input: unknown) => {
      const prompt = prompts.get(stage);
      if (!prompt?.trim()) throw new Error(`تعليمات المرحلة ${stage} غير موجودة`);
      await save({ stage });
      const text = JSON.stringify(input);
      return billedAiCall(scope, { operation: `card_stage${stage}`, key: `card:${run.id}:${stage}`, reference: run.card_id, estInputTokens: Math.ceil((prompt.length + text.length) / 2) + 300, estOutputTokens: 8000 },
        () => understandMessage(prompt, text), (r) => r.usage);
    };
    // Saved prompts own the output contract; do not send a competing schema in the input.
    const understanding = await ai(2, { original_text: run.input_text });
    if (!Object.keys(understanding.raw).length) throw new Error("لم ترجع مرحلة الفهم بيانات قابلة للقراءة");
    await save({ understanding: json(understanding.raw), stage: 3 });
    const entries = await db.from("merge_info_entries").select("*").eq("workspace_id", run.workspace_id).eq("system", run.system);
    if (entries.error) throw new Error(entries.error.message);
    const index = indexOf(entries.data);
    const classified = await ai(3, { understanding: understanding.raw, structure: INFO_FIELDS, index_without_values: index });
    await save({ classified: json(classified.raw) });
    const { items, requests } = parseClassified(classified.raw);
    if (!items.length) throw new Error("لم ترجع مرحلة التفكيك أي معلومات؛ لم ينفذ أي قرار");
    for (const item of items) item.updated_at = run.created_at;
    await save({ classified: json({ ...classified.raw, new_info: items }), stage: 4 });
    // Stage 4: full values are supplied only for the entries requested by stage 3.
    const match = buildMatchFile(items, requests, entries.data);
    await save({ match_file: json(match), stage: 5 });
    const decisionOutput = await ai(5, { match_file: match });
    const decisions = parseDecisions(decisionOutput.raw, items.length, items);
    // New info without approved identifiers is saved directly: reuse a known section by name, else the system assigns stable ids.
    for (const d of decisions) {
      const item = items[d.index];
      if (!item || d.kind !== "create") continue;
      if (!item.info_name || !item.info_value) { d.kind = "review"; d.reason = "المعلومة ناقصة الاسم أو القيمة"; continue; }
      if (!item.section_name) item.section_name = "معلومات عامة";
      const sec = index.find((e) => e.section_name === item.section_name);
      if (!item.section_id || !index.some((e) => e.section_id === item.section_id && e.section_name === item.section_name)) item.section_id = sec?.section_id || `sec_${crypto.randomUUID().slice(0, 8)}`;
      item.subsection_id = subsectionId(item, index);
      if (!item.info_id || index.some((e) => e.info_id === item.info_id)) item.info_id = `info_${crypto.randomUUID().slice(0, 8)}`;
      item.classification_status = "classified";
      index.push({ section_id: item.section_id, section_name: item.section_name, subsection_id: item.subsection_id, subsection_name: item.subsection_name, info_id: item.info_id, info_name: item.info_name });
    }
    // The card's own pictures/voice notes travel with the info it creates, so the reply engine can send them.
    const cardRow = await db.from("guidance_cards").select("do_media").eq("id", run.card_id).eq("workspace_id", run.workspace_id).maybeSingle();
    const cardMedia = json(cardRow.data?.do_media ?? []);
    await save({ decisions: json(decisions), stage: 6, execution: [] });
    const store: ExecutionStore = {
      async read(id) {
        const r = await db.from("merge_info_entries").select("*").eq("id", id).eq("workspace_id", run.workspace_id).eq("system", run.system).maybeSingle();
        if (r.error) throw new Error(r.error.message); return r.data;
      },
      async create(item) {
        const r = await db.from("merge_info_entries").insert({ ...scope, ...fields(item), attachments: cardMedia }).select("id").single();
        if (r.error) throw new Error(r.error.message); return r.data.id;
      },
      async update(old, changes) {
        // Updating an entry keeps its old pictures/voice notes and adds the card's media (no duplicates).
        const attachments = json(mergeAttachments((old as { attachments?: unknown }).attachments, cardMedia));
        let q = db.from("merge_info_entries").update({ ...changes, attachments }).eq("id", old.id).eq("workspace_id", run.workspace_id).eq("system", run.system);
        if (old.updated_at) q = q.eq("updated_at", old.updated_at);
        const r = await q.select("id").maybeSingle();
        if (r.error) throw new Error(r.error.message);
        if (!r.data) throw new Error("تغيرت المعلومة أثناء التنفيذ أو لا تملك صلاحية تعديلها");
      },
      async issue(kind, item, old, details) {
        const r = await db.from("merge_info_issues").insert({ ...scope, run_id: run.id, card_id: run.card_id, kind, old_entry_id: old?.id ?? null, new_info: json(item), details }).select("id").single();
        if (r.error) throw new Error(r.error.message); return r.data.id;
      },
      async readIssue(id) {
        const r = await db.from("merge_info_issues").select("kind,new_info,old_entry_id").eq("id", id).eq("workspace_id", run.workspace_id).eq("system", run.system).maybeSingle();
        if (r.error) throw new Error(r.error.message); return r.data;
      },
    };
    const execution: ExecutionResult[] = [];
    for (const d of decisions) {
      const card = await db.from("guidance_cards").select("version").eq("id", run.card_id).eq("workspace_id", run.workspace_id).eq("system", run.system).single();
      if (card.error || card.data.version !== run.card_version) throw new Error("تم تعديل البطاقة أثناء المعالجة؛ توقفت القرارات المتبقية");
      const result = await executeDecision(d, items[d.index], match.related_old_info, store);
      execution.push(result);
      // Persist each actual result before processing the next decision or generating a report.
      await save({ execution: json(execution) });
    }
    await save({ stage: 7 });
    const prompt = prompts.get(7);
    if (!prompt?.trim()) throw new Error("تعليمات تلخيص النتيجة غير موجودة");
    const report = await billedAiCall(scope, { operation: "card_stage7", key: `card:${run.id}:7`, reference: run.card_id, estInputTokens: Math.ceil((JSON.stringify(execution).length + prompt.length) / 2) + 300, estOutputTokens: 4000 },
      () => draftFinalReply(prompt, JSON.stringify({ execution_results: execution.map((r, i) => ({ ...r, info: items[decisions[i]?.index ?? -1] ? { name: items[decisions[i]!.index]!.info_name, value: items[decisions[i]!.index]!.info_value, section: items[decisions[i]!.index]!.section_name } : undefined })), writing_style: "اكتب للتاجر بالعامية المصرية فقرة بشرية قصيرة: ما الذي حُفظ أو تحدّث فعلًا وما يحتاج مراجعته، بدون معرفات أو أسماء حقول أو JSON" })), (r) => r.usage);
    if (!report.text.trim()) throw new Error("لم يرجع تقرير نهائي؛ نتائج التنفيذ محفوظة");
    return await save({ stage: 7, status: "done", report: report.text });
  } catch (e) {
    return save({ status: "failed", error: e instanceof Error ? e.message : String(e) });
  }
}