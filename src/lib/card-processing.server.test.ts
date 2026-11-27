import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { normalizeItem } from "@/core/cards/pipeline";
import { runCardProcessing } from "./card-processing.server";

const ai = vi.hoisted(() => ({ understandMessage: vi.fn(), draftFinalReply: vi.fn() }));
vi.mock("@/core/ai/lovable.server", () => ai);
vi.mock("./billing.server", () => ({ billedAiCall: async (_scope: unknown, _operation: unknown, call: () => Promise<unknown>) => call() }));

describe("seven-stage card processing integration", () => {
  it.each(["flat", "saved-prompt"])("uses saved prompts verbatim and verifies the full %s schema sequence", async (format) => {
    const prompts = new Map([[2, "تعليمة الفهم الأصلية"], [3, "تعليمة التفكيك الأصلية"], [5, "تعليمة القرار الأصلية"], [7, "تعليمة التقرير الأصلية"]]);
    const info = { ...normalizeItem({ section_name: "الشحن", section_id: "shipping", info_name: "شحن القاهرة", info_id: "cairo", info_value: "40" }), id: "entry", updated_at: "2026-11-26T00:00:00Z" };
    const run: Database["public"]["Tables"]["card_processing_runs"]["Row"] = {
      id: "run", input_media: [{ kind: "image", path: "workspace/guidance/ecommerce/photo.jpg", mime: "image/jpeg" }], workspace_id: "workspace", system: "ecommerce", input_text: "الشحن للقاهرة 50 جنيه", stage: 1, status: "running", created_at: "2026-11-26T00:00:00Z", updated_at: "2026-11-26T00:00:00Z", understanding: null, classified: null, match_file: null, decisions: null, execution: null, error: null, report: null,
    };
    const savedStages: number[] = [];
    const db = { from(table: string) {
      let patch: Record<string, unknown> | null = null;
      const result = () => {
        if (table === "card_processing_runs") {
          if (patch) { Object.assign(run, patch); savedStages.push(run.stage); }
          return { data: { ...run }, error: null };
        }
        if (table === "merge_info_entries") {
          if (patch) Object.assign(info, patch);
          return { data: { ...info }, error: null };
        }
        throw new Error(`Unexpected table: ${table}`);
      };
      const query = {
        update(value: Record<string, unknown>) { patch = value; return query; },
        select() { return query; }, eq() { return query; },
        single: async () => result(), maybeSingle: async () => result(),
        then(resolve: (r: { data: unknown; error: null }) => unknown) { return Promise.resolve({ data: [{ ...info }], error: null }).then(resolve); },
      };
      return query;
    } } as unknown as SupabaseClient<Database>;
    ai.understandMessage.mockReset(); ai.draftFinalReply.mockReset();
    ai.understandMessage
      .mockResolvedValueOnce({ raw: { analysis: "شحن القاهرة 50" }, usage: {} })
      .mockResolvedValueOnce({ raw: format === "flat" ? { new_info: [{ ...info, info_value: "50" }], related_requests: [{ info_id: "cairo" }] } : {
        new_information: [{ section_name: "الشحن", section_id: "shipping", information_name: "شحن القاهرة", information_id: "cairo", value: "50", classification_status: "classified" }], related_information_requests: [{ information_id: "cairo" }],
      }, usage: {} })
      .mockResolvedValueOnce({ raw: format === "flat" ? { decisions: [{ index: 0, decision: "update", target_id: "entry", changes: { info_value: "50" } }] } : {
        matching_results: [{ new_information: { information_id: "cairo" }, information_type: "update", decision: { action: "update", target_information_id: "entry" }, execution_data: { update_data: { value: "50" } } }],
      }, usage: {} });
    const final = await runCardProcessing(db, { ...run }, prompts, { originEntryId: "entry" });
    expect(final.status).toBe("done"); expect(ai.draftFinalReply).not.toHaveBeenCalled();
    expect(final.execution).toEqual([expect.objectContaining({ status: "success", verified: true })]);
    expect(info.info_value).toBe("50");
    expect(info).toHaveProperty("attachments", run.input_media);
    expect(info.status).toBe("active");
    expect(savedStages).toEqual([2, 3, 3, 3, 4, 5, 5, 6, 6, 6, 6]);
    expect(ai.understandMessage.mock.calls.map((args) => args[0])).toEqual([prompts.get(2), prompts.get(3), prompts.get(5)]);
    const stage3Input = JSON.parse(String(ai.understandMessage.mock.calls[1]?.[1])) as { index_without_values: unknown[] };
    expect(stage3Input.index_without_values).toEqual([expect.not.objectContaining({ info_value: "40" })]);
    for (const args of ai.understandMessage.mock.calls) expect(JSON.parse(String(args[1]))).not.toHaveProperty("output_format");
  });
});