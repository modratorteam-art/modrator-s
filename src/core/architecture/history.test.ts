import { describe, expect, it } from "vitest";
import { emptyEdits, initHistory, pendingCount, pushHistory, redo, undo } from "./history";

describe("architecture history", () => {
  it("undoes and redoes edits", () => {
    let h = initHistory(emptyEdits());
    h = pushHistory(h, { ...emptyEdits(), nodes: { a: { node_name: "x" } } });
    h = pushHistory(h, { ...h.present, removedConnections: ["c1"] });
    expect(pendingCount(h.present)).toBe(2);
    h = undo(h); expect(pendingCount(h.present)).toBe(1);
    h = undo(h); expect(pendingCount(h.present)).toBe(0);
    h = redo(h); expect(h.present.nodes["a"]?.node_name).toBe("x");
  });
  it("drops redo after a new edit", () => {
    let h = pushHistory(initHistory(emptyEdits()), { ...emptyEdits(), removedConnections: ["c"] });
    h = undo(h); h = pushHistory(h, { ...emptyEdits(), removedConnections: ["d"] });
    expect(redo(h)).toBe(h);
  });
});
