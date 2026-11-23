import { describe, expect, it } from "vitest";
import { commentDeliveryKey, parseFeedComments, welcomeReply, clampMessengerText } from "./comments";

const payload = (value: Record<string, unknown>, field = "feed") => ({ object: "page", entry: [{ id: "PAGE1", changes: [{ field, value }] }] });
const comment = { item: "comment", verb: "add", comment_id: "C1", post_id: "PAGE1_P1", message: "بكام؟", from: { id: "U1", name: "Ahmed Ali" }, created_time: 1700000000 };

describe("parseFeedComments", () => {
  it("extracts comment_id, post_id, message, from.id and from.name of a new comment", () => {
    expect(parseFeedComments(payload(comment))).toEqual([{ pageId: "PAGE1", commentId: "C1", postId: "PAGE1_P1", parentId: null, message: "بكام؟", fromId: "U1", fromName: "Ahmed Ali", createdTime: 1700000000000 }]);
  });
  it("ignores comments written by the page itself", () => {
    expect(parseFeedComments(payload({ ...comment, from: { id: "PAGE1", name: "My page" } }))).toEqual([]);
  });
  it("ignores edits, removals, reactions and non-feed changes", () => {
    expect(parseFeedComments(payload({ ...comment, verb: "edited" }))).toEqual([]);
    expect(parseFeedComments(payload({ ...comment, verb: "remove" }))).toEqual([]);
    expect(parseFeedComments(payload({ ...comment, item: "reaction" }))).toEqual([]);
    expect(parseFeedComments(payload(comment, "mention"))).toEqual([]);
  });
  it("emits one comment id once even when repeated", () => {
    const p = { object: "page", entry: [{ id: "PAGE1", changes: [{ field: "feed", value: comment }, { field: "feed", value: comment }] }] };
    expect(parseFeedComments(p)).toHaveLength(1);
    expect(commentDeliveryKey(parseFeedComments(p))).toBe("c:C1");
  });
});

describe("welcomeReply", () => {
  it("lists up to 5 active items with prices", () => {
    const t = welcomeReply("Ahmed Ali", [{ name: "شنطة", price: 250, currency: "EGP" }]);
    expect(t).toContain("أهلاً Ahmed");
    expect(t).toContain("• شنطة — 250 EGP");
  });
  it("caps Messenger text at 2000 characters", () => {
    expect(clampMessengerText("x".repeat(2500))).toHaveLength(1998);
  });
});
