import { describe, expect, it } from "vitest";
import { replyGuidanceMedia, validGuidanceMedia } from "./media";
import { selectCards, detectConflicts, type GuidanceCard } from "./index";
const image = { kind: "image" as const, path: "ws/guidance/services/image.png", mime: "image/png" };
const audio = { kind: "audio" as const, path: "ws/guidance/services/audio.webm", mime: "audio/webm" };
const card = (id: string, p: Partial<GuidanceCard>): GuidanceCard => ({ id, situation_ids: ["s"], title: "", item_ids: [], description: "أرسل المرفق", dont_text: "", resolve_text: null, ...p });
describe("guidance attachments", () => {
  it("combines photos and voice, deduplicates exact assets", () => expect(replyGuidanceMedia([{ do_media: [image, audio] }, { do_media: [image] }], "ws", "services")).toEqual([image, audio]));
  it("never sends negative examples", () => expect(replyGuidanceMedia([{ do_media: [image, audio], dont_media: [image] }], "ws", "services")).toEqual([audio]));
  it("rejects another workspace, system, traversal and mismatched mime", () => {
    expect(validGuidanceMedia(image, "other", "services")).toBe(false);
    expect(validGuidanceMedia(image, "ws", "ecommerce")).toBe(false);
    expect(validGuidanceMedia({ ...image, path: "ws/guidance/services/../image.png" }, "ws", "services")).toBe(false);
    expect(validGuidanceMedia({ ...image, mime: "audio/mp3" }, "ws", "services")).toBe(false);
  });
  it("different assets do not collapse identical text cards", () => expect(selectCards([card("a", { do_media: [image] }), card("b", { do_media: [audio] })], [{ id: "s", explicit: true }], null).cards).toHaveLength(2));
  it("same media in positive and negative cards is a conflict", () => expect(detectConflicts(card("a", { do_media: [image] }), [card("b", { description: "", dont_media: [image] })])[0]?.level).toBe("confirmed"));
  it("legacy text-only cards remain supported", () => expect(replyGuidanceMedia([card("a", {})], "ws", "services")).toEqual([]));
});