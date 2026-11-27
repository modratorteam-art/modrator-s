import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { CardRun } from "@/lib/card-processing";
import { CardProcessingResult, processingNotifications } from "./card-processing-result";

const run: CardRun = {
  id: "run-1",
  input_media: [],
  workspace_id: "workspace-1",
  system: "ecommerce",
  input_text: "توجيه",
  status: "running",
  stage: 3,
  understanding: null,
  classified: null,
  match_file: null,
  decisions: null,
  execution: null,
  report: null,
  error: null,
  created_at: "2026-11-27T00:00:00Z",
  updated_at: "2026-11-27T00:00:00Z",
};

afterEach(cleanup);

describe("merge information processing progress and outcomes", () => {
  it("shows all six real stages and marks only the persisted current stage", () => {
    render(<CardProcessingResult run={run} />);
    expect(screen.getAllByRole("listitem")).toHaveLength(6);
    expect(screen.getByText("3. تفكيك وتصنيف المحتوى").closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.getByText("2. فهم وتحليل المحتوى").closest("li")).not.toHaveAttribute("aria-current");
    expect(screen.getByText("6. تنفيذ القرارات والتحقق").closest("li")).not.toHaveAttribute("aria-current");
  });

  it("names created, directly updated, and replacement-updated information from verified results", () => {
    const execution = [
      { status: "success", verified: true, decision: { kind: "create" }, data: { id: "new", info_name: "شكوى العميل من تأخر الطلب" } },
      { status: "success", verified: true, decision: { kind: "update" }, data: { id: "origin", info_name: "استفسار العميل عن الشحن" } },
      { status: "success", verified: true, decision: { kind: "update" }, data: { id: "other", info_name: "اعتراض العميل على السعر" } },
    ] as CardRun["execution"];
    expect(processingNotifications({ ...run, status: "done", stage: 6, execution }, "origin")).toEqual([
      "تم إنشاء معلومة جديدة: شكوى العميل من تأخر الطلب",
      "تم تحديث المعلومة: استفسار العميل عن الشحن",
      "تم تحديث معلومة أخرى: اعتراض العميل على السعر",
    ]);
  });

  it("never announces a failed or unverified write", () => {
    const execution = [{ status: "partial", verified: false, decision: { kind: "create" }, data: { id: "new", info_name: "معلومة" } }] as CardRun["execution"];
    expect(processingNotifications({ ...run, status: "done", execution })).toEqual([]);
    expect(processingNotifications({ ...run, status: "failed", execution })).toEqual([]);
  });
});
