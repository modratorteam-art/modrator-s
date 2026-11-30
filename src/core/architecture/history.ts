/** Local undo/redo stack for unsaved architecture edits. */
export type History<T> = { past: T[]; present: T; future: T[] };
export const initHistory = <T>(present: T): History<T> => ({ past: [], present, future: [] });
export const pushHistory = <T>(h: History<T>, next: T, limit = 200): History<T> =>
  ({ past: [...h.past, h.present].slice(-limit), present: next, future: [] });
export const undo = <T>(h: History<T>): History<T> =>
  h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future] } : h;
export const redo = <T>(h: History<T>): History<T> =>
  h.future.length ? { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) } : h;

export type NodePatch = { node_name?: string; short_name?: string | null; node_type?: string; execution_type?: string; philosophy?: string | null;
  description?: string | null; ai_objective?: string | null; ai_instructions?: string | null; status?: string; x?: number; y?: number };
export type ConnDraft = { id: string; source_node_id: string; target_node_id: string; connection_type: "direct" | "conditional"; connection_label: string | null };
export type EditState = { nodes: Record<string, NodePatch>; addedConnections: ConnDraft[]; removedConnections: string[] };
export const emptyEdits = (): EditState => ({ nodes: {}, addedConnections: [], removedConnections: [] });
export const pendingCount = (e: EditState) => Object.keys(e.nodes).length + e.addedConnections.length + e.removedConnections.length;
