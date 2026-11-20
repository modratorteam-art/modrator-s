import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const state = vi.hoisted(() => ({
  hash: "",
  alert: null as null | {
    pageId: string;
    pageName: string | null;
    active: boolean;
    count: number;
    lastAt: string | null;
  },
  check: { ok: true, error: null as string | null, name: "متجر النور" },
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    hash,
    children,
    className,
  }: {
    to: string;
    hash?: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={`${to}${hash ? `#${hash}` : ""}`} className={className}>
      {children}
    </a>
  ),
  useLocation: ({ select }: { select: (l: { hash: string }) => string }) =>
    select({ hash: state.hash }),
}));
vi.mock("@/lib/scope", () => ({
  useScope: () => ({ workspaceId: "wA", system: "services", userId: "u", role: "owner" }),
}));
vi.mock("@/lib/integrations", () => ({
  useHandoverAlert: () => () => ({
    queryKey: ["handover-alert", state.alert?.pageId ?? "none", state.alert?.active ?? false],
    queryFn: async () => state.alert,
  }),
  useCheckChannel: () => ({
    isPending: false,
    mutate: (_c: string, o: { onSuccess: (r: typeof state.check) => void }) =>
      o.onSuccess(state.check),
  }),
}));

import {
  HandoverAlert,
  HandoverTroubleshootCard,
  TROUBLESHOOT_HANDOVER_ID,
} from "./handover-troubleshoot";

const show = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const TITLE = "السبب 1 لتعطل الرسائل: تعارض مع ردود فيسبوك التلقائية (قفل المحادثة)";
afterEach(() => {
  cleanup();
  state.hash = "";
  state.alert = null;
});

describe("Handover alert", () => {
  it("links to the troubleshooting anchor in Settings and names the page", async () => {
    state.alert = { pageId: "P1", pageName: "متجر النور", active: true, count: 2, lastAt: null };
    show(<HandoverAlert />);
    const link = await screen.findByRole("link", { name: "عرض خطوات الحل السريع ←" });
    expect(link).toHaveAttribute("href", "/app/health#troubleshoot-handover");
    expect(screen.getByText("تنبيه: تعارض في التحكم برسائل فيسبوك")).toBeInTheDocument();
    expect(screen.getByText("الصفحة: متجر النور")).toBeInTheDocument();
  });
  it("is hidden when there is no active conflict", async () => {
    state.alert = { pageId: "P1", pageName: "متجر النور", active: false, count: 0, lastAt: null };
    const { container } = show(<HandoverAlert />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container).toBeEmptyDOMElement();
  });
});

describe("Troubleshooting card", () => {
  it("is closed by default and opens on click", () => {
    show(<HandoverTroubleshootCard canEdit />);
    const header = screen.getByRole("button", { name: TITLE });
    expect(header).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("المشكلة ببساطة")).toBeNull();
    fireEvent.click(header);
    expect(header).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("المشكلة ببساطة")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /فتح إعدادات الردود التلقائية/ })).toHaveAttribute(
      "target",
      "_blank",
    );
  });
  it("shows separate mobile steps for the Business Suite app and the mobile browser", () => {
    show(<HandoverTroubleshootCard canEdit />);
    fireEvent.click(screen.getByRole("button", { name: TITLE }));
    expect(screen.getByText("إذا كنت تستخدم الموبايل")).toBeInTheDocument();
    expect(
      screen.getByText("الطريقة الأولى: تطبيق Meta Business Suite (الأسهل)"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("الطريقة الثانية: متصفح الموبايل (Chrome أو Safari)"),
    ).toBeInTheDocument();
    expect(screen.getByText(/طلب موقع سطح المكتب/)).toBeInTheDocument();
  });
  it("is the anchor target and highlighted only when navigated to by hash", () => {
    const a = show(<HandoverTroubleshootCard canEdit />);
    const card = document.getElementById(TROUBLESHOOT_HANDOVER_ID)!;
    expect(card.className).not.toContain("ring-2");
    a.unmount();
    state.hash = TROUBLESHOOT_HANDOVER_ID;
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    show(<HandoverTroubleshootCard canEdit />);
    expect(document.getElementById(TROUBLESHOOT_HANDOVER_ID)!.className).toContain("ring-2");
    expect(scroll).toHaveBeenCalled();
    expect(screen.getByRole("button", { name: TITLE })).toHaveAttribute("aria-expanded", "false");
  });
  it("recheck shows the real connection result separately from conversation control", async () => {
    state.alert = { pageId: "P1", pageName: "متجر النور", active: true, count: 1, lastAt: null };
    show(<HandoverTroubleshootCard canEdit />);
    fireEvent.click(screen.getByRole("button", { name: TITLE }));
    fireEvent.click(await screen.findByRole("button", { name: "إعادة فحص اتصال الصفحة" }));
    expect(screen.getByRole("status")).toHaveTextContent("اتصال الصفحة: سليم — تفويض الصفحة صالح.");
    expect(screen.getByRole("status")).toHaveTextContent(
      "هذا لا يثبت أن تطبيقنا يتحكم في كل المحادثات",
    );
    expect(screen.getByText(/يوجد تعارض حديث لم يُحل بعد/)).toBeInTheDocument();
    state.check = { ok: false, error: "Meta 400: Invalid token", name: "" };
    fireEvent.click(screen.getByRole("button", { name: "إعادة فحص اتصال الصفحة" }));
    expect(screen.getByRole("status")).toHaveTextContent("تعذر التحقق — Meta 400: Invalid token");
  });
});
