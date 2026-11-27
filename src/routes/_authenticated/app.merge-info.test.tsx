import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { MergeInfoRow, MergeInfoPatch } from "@/lib/merge-info";
import { ExecutiveReport, EXECUTIVE_FIELDS } from "./app.merge-info";

vi.mock("@/lib/guidance", () => ({ uploadGuidanceMedia: vi.fn(async (_scope, file: Blob) => ({ kind: file.type.startsWith("image/") ? "image" : "audio", path: `workspace-1/guidance/ecommerce/${file.size}-${file.type}`, mime: file.type })) }));
vi.mock("@/lib/media", () => ({ mediaUrlQuery: (path: string) => ({ queryKey: ["media", path], queryFn: async () => "data:image/png;base64,iVBORw0KGgo=" }) }));

const row = {
  id: "row-1",
  workspace_id: "workspace-1",
  system: "ecommerce",
  section_name: "الشحن",
  section_id: "shipping",
  subsection_name: "مدينة السادات",
  subsection_id: "sadat",
  info_name: "تكلفة الشحن",
  info_id: "shipping_sadat",
  info_value: "50 جنيه",
  use_when: '["العميل يسأل عن الشحن"]',
  do_not_use_when: "[]",
  usage_conditions: '{"conditions":[],"controls":[]}',
  use_with_whom: "كل العملاء",
  do_not_use_with_whom: "",
  priority: "عالية",
  status: "active",
  source_method: "ثابتة",
  notes: "الشحن لمدينة السادات بخمسين جنيه",
  attachments: [],
  created_at: "2026-11-27T00:00:00Z",
  updated_at: "2026-11-27T00:00:00Z",
} as MergeInfoRow;

afterEach(cleanup);

describe("merge-info execution report editing", () => {
  it.each(EXECUTIVE_FIELDS.filter((field) => field.key !== "status" && !field.locked))("saves only the chosen field: $key", async (field) => {
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => {});
    render(<ExecutiveReport row={row} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: `تعديل ${field.label}` }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  قيمة جديدة  " } });
    fireEvent.click(screen.getByRole("button", { name: `حفظ ${field.label}` }));
    await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith({ [field.key]: "قيمة جديدة" }));
  });

  it("does not save an empty name", () => {
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => {});
    render(<ExecutiveReport row={row} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "تعديل اسم المعلومة" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ اسم المعلومة" }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it("cancels without persisting the name", () => {
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => {});
    render(<ExecutiveReport row={row} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "تعديل اسم المعلومة" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "اسم آخر" } });
    fireEvent.click(screen.getByRole("button", { name: "إلغاء تعديل اسم المعلومة" }));
    fireEvent.click(screen.getByRole("button", { name: "تعديل اسم المعلومة" }));
    expect(screen.getByRole("textbox")).toHaveValue(row.info_name);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not allow editing when no authorized save action is provided", () => {
    render(<ExecutiveReport row={row} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("preserves structured conditions when another field is saved", async () => {
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => {});
    render(<ExecutiveReport row={row} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "تعديل قيمة المعلومة" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "75 جنيه" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ قيمة المعلومة" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith({ info_value: "75 جنيه" }));
    expect(row.usage_conditions).toBe('{"conditions":[],"controls":[]}');
  });

  it("keeps the edited value available after a failed save", async () => {
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => { throw new Error("تعذر الحفظ"); });
    render(<ExecutiveReport row={row} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "تعديل الأولوية" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "متوسطة" } });
    fireEvent.click(screen.getByRole("button", { name: "حفظ الأولوية" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "حفظ الأولوية" })).toBeEnabled());
    expect(screen.getByRole("textbox")).toHaveValue("متوسطة");
  });

  it("saves a changed activation state without changing other report fields", async () => {
    // JSDOM lacks this browser method used by Radix's option focus handling.
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value: vi.fn() });
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => {});
    render(<ExecutiveReport row={row} onSave={onSave} />);
    fireEvent.click(screen.getByRole("button", { name: "تعديل الحالة" }));
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowDown" });
    fireEvent.click(await screen.findByRole("option", { name: "غير مفعّلة" }));
    fireEvent.click(screen.getByRole("button", { name: "حفظ الحالة" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith({ status: "inactive" }));
  });
});

const scope = { workspaceId: "workspace-1", userId: "owner", system: "ecommerce", role: "owner" } as const;
const original = { kind: "image", path: "workspace-1/guidance/ecommerce/original.png", mime: "image/png" } as const;
function showMedia(onSave: (patch: MergeInfoPatch) => Promise<void>) {
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ExecutiveReport row={{ ...row, attachments: [original] }} scope={scope} onSave={onSave} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "تعديل المرفقات" }));
}

describe("locked identifiers", () => {
  it.each(["المعرّف الأساسي", "معرّف التفريع الأول", "معرّف المعلومة"])("offers no edit button for %s", (label) => {
    render(<ExecutiveReport row={row} onSave={vi.fn(async () => {})} />);
    expect(screen.queryByRole("button", { name: `تعديل ${label}` })).toBeNull();
  });
});

describe("execution report attachments", () => {
  it("adds images and audio without losing the original attachment, and saves paths only", async () => {
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => {});
    showMedia(onSave);
    fireEvent.change(screen.getByLabelText("صور بيانات التنفيذ"), { target: { files: [new File(["image"], "new.png", { type: "image/png" })] } });
    await waitFor(() => expect(screen.getByRole("button", { name: "حفظ المرفقات" })).toBeEnabled());
    fireEvent.change(screen.getByLabelText("صوت بيانات التنفيذ"), { target: { files: [new File(["audio"], "new.mp3", { type: "audio/mpeg" })] } });
    await waitFor(() => expect(screen.getByRole("button", { name: "حفظ المرفقات" })).toBeEnabled());
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "حفظ المرفقات" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith({ attachments: [original,
      { kind: "image", path: "workspace-1/guidance/ecommerce/5-image/png", mime: "image/png" },
      { kind: "audio", path: "workspace-1/guidance/ecommerce/5-audio/mpeg", mime: "audio/mpeg" },
    ] }));
  });

  it("removes the last attachment only when saved", async () => {
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => {});
    showMedia(onSave);
    fireEvent.click(screen.getByRole("button", { name: "حذف مرفق من بيانات التنفيذ" }));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "حفظ المرفقات" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledExactlyOnceWith({ attachments: [] }));
  });

  it("cancels attachment removal without changing saved media", () => {
    const onSave = vi.fn(async (_patch: MergeInfoPatch) => {});
    showMedia(onSave);
    fireEvent.click(screen.getByRole("button", { name: "حذف مرفق من بيانات التنفيذ" }));
    fireEvent.click(screen.getByRole("button", { name: "إلغاء تعديل المرفقات" }));
    fireEvent.click(screen.getByRole("button", { name: "تعديل المرفقات" }));
    expect(screen.getByRole("button", { name: "حذف مرفق من بيانات التنفيذ" })).toBeEnabled();
    expect(onSave).not.toHaveBeenCalled();
  });
});
