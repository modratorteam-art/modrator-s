import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OrderCopyButton } from "./order-copy-button";
import type { CopyOrder } from "@/lib/orders-copy";

const mocks = vi.hoisted(() => ({ fields: vi.fn(), success: vi.fn(), error: vi.fn(), write: vi.fn() }));
vi.mock("@/lib/operations", () => ({ orderCopyFields: mocks.fields }));
vi.mock("@/lib/scope", () => ({ useScope: () => ({ workspaceId: "workspace-1", system: "ecommerce" }) }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));

const order: CopyOrder = {
  id: "order-1", reference: "A123", workspace_id: "workspace-1", system: "ecommerce",
  status: "confirmed", lifecycle: "active", is_active: true, created_at: "2026-12-12T10:00:00Z",
  updated_at: "2026-12-12T10:00:00Z", customer_id: null, conversation_id: null,
  delivery_zone_id: null, recipient_name: "منى", phone: "01012345678", shipping_address: "شارع 10",
  shipping_city: "القاهرة", subtotal: 220, shipping_amount: 50, discount_amount: 0, total: 270,
  currency: "EGP", notes: "تغليف هدية", status_source: null, status_updated_at: null,
  dafter_status: null, dafter_occurred_at: null, last_sync_status: null, last_sync_app: null,
  last_sync_at: null, last_sync_error: null, collected_amount: null, customers: null,
  print_count: 0,
  printed_at: null,
  order_items: [{ item_name: "شنطة", quantity: 1, unit_price: 220, total_price: 220, notes: null }],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.fields.mockResolvedValue([{ label: "هاتف بديل", value: "01198765432" }]);
  mocks.write.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: mocks.write } });
});

describe("order copy action", () => {
  it("copies the requested summary and alternate phone with one click", async () => {
    render(<OrderCopyButton order={order} />);
    fireEvent.click(screen.getByRole("button", { name: "نسخ الطلب A123" }));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledTimes(1));
    expect(mocks.write).toHaveBeenCalledTimes(1);
    const copied: unknown = mocks.write.mock.calls[0]?.[0];
    expect(copied).toEqual(expect.stringContaining("A123"));
    expect(copied).toEqual(expect.stringContaining("01198765432"));
    expect(copied).toEqual(expect.stringContaining("270 EGP"));
    expect(copied).toEqual(expect.stringContaining("اسم العميل: منى"));
    expect(copied).toEqual(expect.stringContaining("الإجمالي شامل الشحن: 270 EGP"));
    expect(copied).not.toEqual(expect.stringContaining("الحالة:"));
    expect(mocks.fields).toHaveBeenCalledWith({ workspaceId: "workspace-1", system: "ecommerce" }, "order-1");
  });
  it("does not copy incomplete data or claim success when extra values cannot load", async () => {
    mocks.fields.mockRejectedValue(new Error("تعذر قراءة الخانات"));
    render(<OrderCopyButton order={order} />);
    fireEvent.click(screen.getByRole("button", { name: "نسخ الطلب A123" }));
    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.write).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
  });
  it("reports clipboard rejection without claiming success and allows retry", async () => {
    mocks.write.mockRejectedValueOnce(new Error("NotAllowedError"));
    render(<OrderCopyButton order={order} />);
    const button = screen.getByRole("button", { name: "نسخ الطلب A123" });
    fireEvent.click(button);
    await waitFor(() => expect(mocks.error).toHaveBeenCalledTimes(1));
    expect(mocks.success).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(mocks.success).toHaveBeenCalledTimes(1));
  });
});