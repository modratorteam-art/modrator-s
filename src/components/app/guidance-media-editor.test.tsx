import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { GuidanceMediaEditor } from "./guidance-media-editor";

vi.mock("@/lib/guidance", () => ({ uploadGuidanceMedia: vi.fn(async (_s, f: Blob) => ({ kind: f.type.startsWith("image") ? "image" : "audio", path: `ws/guidance/services/${f.size}-${f.type}`, mime: f.type })) }));
vi.mock("@/lib/media", () => ({ mediaUrlQuery: (path: string) => ({ queryKey: [path], queryFn: async () => "data:image/png;base64,iVBORw0KGgo=" }) }));
const props = () => ({ scope: { workspaceId: "ws", userId: "user", system: "services", role: "owner" } as const, label: "افعل", value: [], onChange: vi.fn(), onBusy: vi.fn() });
function show(p: ReturnType<typeof props>) { return render(<QueryClientProvider client={new QueryClient()}><GuidanceMediaEditor {...p} /></QueryClientProvider>); }
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
describe("guidance media controls", () => {
  it("offers separate multiple image and audio pickers", () => {
    show(props());
    expect(screen.getByLabelText("صور افعل")).toHaveAttribute("multiple");
    expect(screen.getByLabelText("صوت افعل")).toHaveAttribute("accept", "audio/*");
    expect(screen.getByRole("button", { name: "تسجيل صوت في افعل" })).toBeEnabled();
  });
  it("uploads several images without overwriting earlier additions", async () => {
    const p = props(); show(p);
    fireEvent.change(screen.getByLabelText("صور افعل"), { target: { files: [new File(["a"], "a.png", { type: "image/png" }), new File(["bb"], "b.png", { type: "image/png" })] } });
    await waitFor(() => expect(p.onChange).toHaveBeenLastCalledWith(expect.arrayContaining([expect.objectContaining({ path: "ws/guidance/services/1-image/png" }), expect.objectContaining({ path: "ws/guidance/services/2-image/png" })])));
    expect(p.onBusy).toHaveBeenLastCalledWith(false);
  });
  it("records a complete audio blob after stopping and releases the microphone", async () => {
    const stopTrack = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) } });
    class Recorder {
      static isTypeSupported() { return true; }
      state = "inactive"; mimeType = "audio/webm";
      ondataavailable?: (e: { data: Blob }) => void; onstop?: () => void;
      start() { this.state = "recording"; }
      stop() { this.state = "inactive"; this.ondataavailable?.({ data: new Blob(["audio"], { type: this.mimeType }) }); this.onstop?.(); }
    }
    vi.stubGlobal("MediaRecorder", Recorder);
    const p = props(); show(p);
    fireEvent.click(screen.getByRole("button", { name: "تسجيل صوت في افعل" }));
    await screen.findByRole("button", { name: "إيقاف التسجيل في افعل" });
    fireEvent.click(screen.getByRole("button", { name: "إيقاف التسجيل في افعل" }));
    await waitFor(() => expect(p.onChange).toHaveBeenCalledWith([expect.objectContaining({ kind: "audio", mime: "audio/webm" })]));
    expect(stopTrack).toHaveBeenCalled(); expect(p.onBusy).toHaveBeenLastCalledWith(false);
  });
});