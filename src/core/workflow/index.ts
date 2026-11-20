// Workflow Engine: deterministic, data-driven. Only registered condition operators and action types run;
// no code stored in the database is ever executed.
export type NodeType = "start" | "action" | "decision" | "wait" | "exit" | "goto_flow";

export const ACTION_TYPES = ["draft_reply", "request_human", "set_context", "pause_auto_reply"] as const;
export type ActionType = (typeof ACTION_TYPES)[number];
export interface Action { type: ActionType; key?: string | undefined; value?: string | undefined }

export const CONDITION_FIELDS = ["intent", "intent_state", "confidence", "event_type", "message", "has_missing_info", "context", "intent_signal", "intent_changed", "previous_intent", "needs_human", "loop_count", "timed_out"] as const;
export const CONDITION_OPS = ["eq", "neq", "gte", "lte", "contains", "truthy", "falsy"] as const;
export interface Condition { field: (typeof CONDITION_FIELDS)[number]; key?: string | undefined; op: (typeof CONDITION_OPS)[number]; value?: string | undefined }

export type Match = "all" | "any";
export interface WorkflowNode {
  id: string; type: NodeType; label: string; loop?: string | undefined; actions?: Action[] | undefined; target_flow_id?: string | undefined;
  /** Loop guard: max entries of this node per execution; on overflow go to loop_exit_to (or stop safely). */
  max_iterations?: number | undefined; loop_exit_to?: string | undefined;
  /** Wait timeout: after N minutes a "timeout" event moves the run to timeout_to. */
  timeout_minutes?: number | undefined; timeout_to?: string | undefined;
}
export interface WorkflowTransition { id: string; from: string; to: string; priority: number; conditions: Condition[]; match?: Match | undefined; is_default?: boolean | undefined; reason?: string | undefined }
export interface FlowTriggers { match?: Match | undefined; conditions: Condition[] }
export interface WorkflowDefinition {
  start: string; nodes: WorkflowNode[]; transitions: WorkflowTransition[];
  /** When the flow may start; empty = always eligible. */
  triggers?: FlowTriggers | undefined;
  /** Lower = preferred among matching flows. */
  priority?: number | undefined;
  /** Re-check triggers when intent changes; stop and switch if they no longer match. Default true. */
  reevaluate_on_intent_change?: boolean | undefined;
}

export interface EngineInput {
  eventId: string;
  /** ms epoch; used for wait timeouts. */
  now?: number | undefined;
  eventType: string;
  message: string;
  intent: { primary_intent: string | null; state: string; confidence: number; missing_info: string[]; signals?: string[]; changed?: boolean; previous_intent?: string | null; needs_human?: boolean } | null;
}
export interface ExecState { current: string; stepCount: number; budget: number; context: Record<string, string> }
export interface StepRecord { node_id: string; node_type: NodeType; outcome: string; reason: string | null; result: Record<string, unknown> }
export interface Effect { idempotencyKey: string; nodeId: string; action: Action }
export interface RunResult {
  status: "running" | "waiting" | "completed" | "failed" | "handoff";
  current: string; stepCount: number; context: Record<string, string>;
  steps: StepRecord[]; effects: Effect[]; error?: string | undefined; handoffFlowId?: string | undefined;
}

export const MAX_STEPS_PER_EVENT = 25;
export const MAX_NODE_VISITS_PER_EVENT = 5;
export const MAX_ITERATIONS_LIMIT = 50;
const iterKey = (id: string) => `__iter:${id}`;
const WAIT_KEY = "__wait_until";

export function validateDefinition(def: WorkflowDefinition): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  for (const n of def.nodes) {
    if (!n.id.trim()) errs.push("خطوة بدون معرّف");
    if (ids.has(n.id)) errs.push(`معرّف مكرر: ${n.id}`);
    ids.add(n.id);
    for (const a of n.actions ?? []) if (!ACTION_TYPES.includes(a.type)) errs.push(`إجراء غير مسموح: ${a.type}`);
    if (n.type === "goto_flow" && !n.target_flow_id) errs.push(`الخطوة ${n.id}: لم يُحدد المسار الهدف`);
    if (n.max_iterations != null && (!Number.isInteger(n.max_iterations) || n.max_iterations < 1 || n.max_iterations > MAX_ITERATIONS_LIMIT))
      errs.push(`الخطوة ${n.id}: حد التكرار يجب أن يكون بين 1 و${MAX_ITERATIONS_LIMIT}`);
    if (n.timeout_minutes != null && (!(n.timeout_minutes > 0) || n.type !== "wait")) errs.push(`الخطوة ${n.id}: المهلة تخص خطوات الانتظار فقط وبقيمة موجبة`);
    if (n.timeout_minutes != null && !n.timeout_to) errs.push(`الخطوة ${n.id}: حدد الخطوة التالية عند انتهاء المهلة`);
  }
  for (const n of def.nodes) {
    if (n.loop_exit_to && !ids.has(n.loop_exit_to)) errs.push(`الخطوة ${n.id}: خطوة الخروج من الحلقة غير موجودة`);
    if (n.timeout_to && !ids.has(n.timeout_to)) errs.push(`الخطوة ${n.id}: خطوة انتهاء المهلة غير موجودة`);
    if (def.transitions.filter((t) => t.from === n.id && t.is_default).length > 1) errs.push(`الخطوة ${n.id}: أكثر من فرع افتراضي`);
  }
  for (const c of def.triggers?.conditions ?? []) if (!CONDITION_FIELDS.includes(c.field) || !CONDITION_OPS.includes(c.op)) errs.push("شرط تشغيل غير صالح");
  const starts = def.nodes.filter((n) => n.type === "start");
  if (starts.length !== 1) errs.push("يجب وجود نقطة بداية واحدة بالضبط");
  if (!ids.has(def.start)) errs.push("نقطة البداية غير موجودة");
  if (!def.nodes.some((n) => n.type === "exit" || n.type === "goto_flow")) errs.push("يجب وجود نقطة إنهاء أو انتقال لمسار آخر");
  for (const t of def.transitions) {
    if (!ids.has(t.from) || !ids.has(t.to)) errs.push(`انتقال ${t.id} يشير إلى خطوة غير موجودة`);
    if (def.nodes.find((n) => n.id === t.from)?.type === "exit") errs.push(`لا يمكن الانتقال من نقطة إنهاء (${t.id})`);
    for (const c of t.conditions) {
      if (!CONDITION_FIELDS.includes(c.field) || !CONDITION_OPS.includes(c.op)) errs.push(`شرط غير صالح في ${t.id}`);
      if (c.field === "context" && !c.key) errs.push(`شرط سياق بدون مفتاح في ${t.id}`);
    }
  }
  // Reachability from start
  const seen = new Set<string>([def.start]);
  const queue = [def.start];
  while (queue.length) {
    const cur = queue.shift()!;
    const n = def.nodes.find((x) => x.id === cur);
    const next = [...def.transitions.filter((t) => t.from === cur).map((t) => t.to), n?.loop_exit_to, n?.timeout_to].filter((x): x is string => !!x);
    for (const to of next) if (!seen.has(to)) { seen.add(to); queue.push(to); }
  }
  for (const n of def.nodes) if (!seen.has(n.id)) errs.push(`الخطوة ${n.id} لا يمكن الوصول إليها`);
  for (const n of def.nodes)
    if (n.type !== "exit" && n.type !== "goto_flow" && !def.transitions.some((t) => t.from === n.id))
      errs.push(`الخطوة ${n.id} بلا انتقال خارج`);
  return [...new Set(errs)];
}

function fieldValue(c: Condition, input: EngineInput, ctx: Record<string, string>): string | number | boolean | null {
  switch (c.field) {
    case "intent": return input.intent?.primary_intent ?? null;
    case "intent_state": return input.intent?.state ?? "undetermined";
    case "confidence": return input.intent?.confidence ?? 0;
    case "event_type": return input.eventType;
    case "message": return input.message;
    case "has_missing_info": return (input.intent?.missing_info.length ?? 0) > 0;
    case "context": return ctx[c.key ?? ""] ?? null;
    // Signal match: value names one signal (e.g. IntentUpdated); true when present in this evaluation.
    case "intent_signal": return input.intent?.signals?.includes(String(c.value)) ? String(c.value) : null;
    case "intent_changed": return input.intent?.changed ?? false;
    case "previous_intent": return input.intent?.previous_intent ?? null;
    case "needs_human": return input.intent?.needs_human ?? false;
    case "loop_count": return Number(ctx[iterKey(c.key ?? "")] ?? 0);
    case "timed_out": return input.eventType === "timeout";
  }
}

export function evalCondition(c: Condition, input: EngineInput, ctx: Record<string, string>): boolean {
  const v = fieldValue(c, input, ctx);
  const want = c.value ?? "";
  switch (c.op) {
    case "eq": return String(v ?? "") === want;
    case "neq": return String(v ?? "") !== want;
    case "gte": return Number(v) >= Number(want);
    case "lte": return Number(v) <= Number(want);
    case "contains": return String(v ?? "").toLowerCase().includes(want.toLowerCase());
    case "truthy": return Boolean(v) && v !== "false";
    case "falsy": return !v || v === "false";
  }
}

export function matches(conds: Condition[], match: Match | undefined, input: EngineInput, ctx: Record<string, string>) {
  if (!conds.length) return true;
  return match === "any" ? conds.some((c) => evalCondition(c, input, ctx)) : conds.every((c) => evalCondition(c, input, ctx));
}

/** Ordered by priority; the default branch is only taken when no other branch matches. */
export function pickTransition(def: WorkflowDefinition, from: string, input: EngineInput, ctx: Record<string, string>) {
  const out = def.transitions.filter((t) => t.from === from).sort((a, b) => a.priority - b.priority);
  return out.filter((t) => !t.is_default).find((t) => matches(t.conditions, t.match, input, ctx)) ?? out.find((t) => t.is_default);
}

export interface FlowCandidate { id: string; item_id: string | null; system: string; def: WorkflowDefinition }
/** Choose the flow for a conversation: valid + triggers match + same system; item-specific first, then priority. */
export function selectFlow(cands: FlowCandidate[], conv: { item_id: string | null; system: string }, input: EngineInput): { flow: FlowCandidate; reason: string } | null {
  const ok = cands.filter((f) => f.system === conv.system && validateDefinition(f.def).length === 0 && (!f.item_id || f.item_id === conv.item_id)
    && matches(f.def.triggers?.conditions ?? [], f.def.triggers?.match, input, {}));
  ok.sort((a, b) => Number(!!b.item_id) - Number(!!a.item_id) || (a.def.priority ?? 100) - (b.def.priority ?? 100));
  const f = ok[0];
  if (!f) return null;
  const why = [f.item_id ? "مرتبط بعنصر المحادثة" : "مسار عام", f.def.triggers?.conditions.length ? "شروط التشغيل متحققة" : "بدون شروط تشغيل", `الأولوية ${f.def.priority ?? 100}`];
  return { flow: f, reason: why.join(" · ") };
}

/** Context changed (intent) and the running flow's triggers no longer hold. */
export function shouldLeaveFlow(def: WorkflowDefinition, input: EngineInput): boolean {
  if (def.reevaluate_on_intent_change === false || !input.intent?.changed) return false;
  const t = def.triggers;
  return !!t?.conditions.length && !matches(t.conditions, t.match, input, {});
}

/** goto_flow targets must stay in the same workspace and system. */
export function canHandoff(from: { workspace_id: string; system: string }, target: { workspace_id: string; system: string } | null): boolean {
  return !!target && target.workspace_id === from.workspace_id && target.system === from.system;
}

/** Apply effects in order; stop at the first failure so dependent effects never run. */
export async function applyInOrder<E>(effects: E[], apply: (e: E) => Promise<void>): Promise<{ applied: number; failed: { effect: E; error: string } | null }> {
  let applied = 0;
  for (const e of effects) {
    try { await apply(e); applied++; } catch (err) { return { applied, failed: { effect: e, error: err instanceof Error ? err.message : String(err) } }; }
  }
  return { applied, failed: null };
}

/** Advance an execution with one event. `resuming` = the execution was waiting at `state.current`. */
export function runWorkflow(def: WorkflowDefinition, state: ExecState, input: EngineInput, resuming: boolean): RunResult {
  const ctx = { ...state.context };
  const steps: StepRecord[] = [];
  const effects: Effect[] = [];
  const visits = new Map<string, number>();
  let current = state.current;
  let stepCount = state.stepCount;
  let first = true;
  const done = (status: RunResult["status"], extra: Partial<RunResult> = {}): RunResult =>
    ({ status, current, stepCount, context: ctx, steps, effects, ...extra });

  for (let i = 0; ; i++) {
    if (stepCount >= state.budget) return done("failed", { error: "تم تجاوز ميزانية خطوات التنفيذ" });
    if (i >= MAX_STEPS_PER_EVENT) return done("failed", { error: "تم تجاوز الحد الأقصى للخطوات لكل حدث (حماية من الحلقات)" });
    const node = def.nodes.find((n) => n.id === current);
    if (!node) return done("failed", { error: `خطوة غير موجودة: ${current}` });
    const v = (visits.get(node.id) ?? 0) + 1;
    visits.set(node.id, v);
    if (v > MAX_NODE_VISITS_PER_EVENT) return done("failed", { error: `حلقة لا نهائية عند ${node.id}` });
    const resumingHere = first && resuming;
    if (!resumingHere) {
      // Loop guard across the whole execution (persisted in context)
      const it = Number(ctx[iterKey(node.id)] ?? 0) + 1;
      ctx[iterKey(node.id)] = String(it);
      if (node.max_iterations && it > node.max_iterations) {
        stepCount++;
        steps.push({ node_id: node.id, node_type: node.type, outcome: "loop_exhausted", reason: `بلغت الحلقة حدها (${node.max_iterations})`, result: { iterations: it - 1 } });
        if (!node.loop_exit_to) return done("failed", { error: `توقف آمن: تجاوز حد تكرار ${node.id}` });
        current = node.loop_exit_to; first = false; continue;
      }
    }

    if (node.type === "exit") { stepCount++; steps.push({ node_id: node.id, node_type: node.type, outcome: "completed", reason: null, result: {} }); return done("completed"); }
    if (node.type === "goto_flow") {
      stepCount++;
      steps.push({ node_id: node.id, node_type: node.type, outcome: "handoff", reason: "انتقال إلى مسار آخر", result: { target_flow_id: node.target_flow_id } });
      return done("handoff", { handoffFlowId: node.target_flow_id });
    }
    if (node.type === "wait" && !resumingHere) {
      stepCount++;
      if (node.timeout_minutes) ctx[WAIT_KEY] = String((input.now ?? Date.now()) + node.timeout_minutes * 60_000);
      else delete ctx[WAIT_KEY];
      steps.push({ node_id: node.id, node_type: node.type, outcome: "waiting", reason: "بانتظار حدث جديد", result: node.timeout_minutes ? { timeout_minutes: node.timeout_minutes } : {} });
      return done("waiting");
    }
    if (node.type === "wait" && resumingHere && input.eventType === "timeout") {
      const until = Number(ctx[WAIT_KEY] ?? 0);
      if (!until || (input.now ?? Date.now()) < until) return done("waiting"); // not due yet: nothing happens
      delete ctx[WAIT_KEY];
      if (!node.timeout_to || !def.nodes.some((n) => n.id === node.timeout_to)) {
        stepCount++;
        steps.push({ node_id: node.id, node_type: node.type, outcome: "timeout", reason: "انتهت المهلة ولا توجد خطوة صالحة — إيقاف آمن", result: {} });
        return done("failed", { error: "انتهت مهلة الانتظار بلا خطوة تالية صالحة" });
      }
      stepCount++;
      steps.push({ node_id: node.id, node_type: node.type, outcome: "timeout", reason: "انتهت مهلة الانتظار", result: { to: node.timeout_to } });
      current = node.timeout_to; first = false; continue;
    }
    if (resumingHere && input.eventType === "timeout") return done("waiting"); // timeouts only act on wait steps
    if (node.type === "wait" && resumingHere) delete ctx[WAIT_KEY];
    // Resuming at a non-wait node (e.g. after a pause) re-runs nothing: actions only run on entry.
    const runActions = (node.type === "start" || node.type === "action") && !resumingHere;
    const result: Record<string, unknown> = {};
    if (runActions) {
      (node.actions ?? []).forEach((a, idx) => {
        if (!ACTION_TYPES.includes(a.type)) return;
        if (a.type === "set_context" && a.key) ctx[a.key] = a.value ?? "";
        effects.push({ idempotencyKey: `${input.eventId}:${node.id}:${idx}`, nodeId: node.id, action: a });
      });
      result["actions"] = (node.actions ?? []).map((a) => a.type);
    }
    stepCount++;
    first = false;
    const t = pickTransition(def, node.id, input, ctx);
    if (!t) {
      steps.push({ node_id: node.id, node_type: node.type, outcome: "no_transition", reason: "لم يتحقق أي شرط انتقال", result });
      return done("waiting");
    }
    steps.push({ node_id: node.id, node_type: node.type, outcome: "transition", reason: t.reason || (t.is_default ? "الفرع الافتراضي" : `انتقال ${t.id} → ${t.to}`), result: { ...result, transition: t.id, to: t.to, default: !!t.is_default } });
    current = t.to;
  }
}

/** Starter template — clearly a customizable draft, not run results. */
export function templateDefinition(): WorkflowDefinition {
  return {
    start: "بداية",
    nodes: [
      { id: "بداية", type: "start", label: "بداية", loop: "الاستقبال" },
      { id: "فحص", type: "decision", label: "هل المعلومات كافية؟", loop: "الاستقبال" },
      { id: "تجهيز_رد", type: "action", label: "تجهيز رد", loop: "الرد", actions: [{ type: "draft_reply" }] },
      { id: "تحويل_بشري", type: "action", label: "تحويل لتدخل بشري", loop: "التدخل", actions: [{ type: "request_human" }] },
      { id: "انتظار", type: "wait", label: "انتظار رسالة العميل", loop: "الرد" },
      { id: "إنهاء", type: "exit", label: "إنهاء" },
    ],
    transitions: [
      { id: "t1", from: "بداية", to: "فحص", priority: 1, conditions: [] },
      { id: "t2", from: "فحص", to: "تحويل_بشري", priority: 1, conditions: [{ field: "has_missing_info", op: "truthy" }], reason: "معلومات ناقصة" },
      { id: "t3", from: "فحص", to: "تجهيز_رد", priority: 2, conditions: [{ field: "confidence", op: "gte", value: "0.6" }], reason: "نية مرجحة" },
      { id: "t4", from: "فحص", to: "تحويل_بشري", priority: 3, conditions: [], reason: "ثقة منخفضة" },
      { id: "t5", from: "تجهيز_رد", to: "انتظار", priority: 1, conditions: [] },
      { id: "t6", from: "تحويل_بشري", to: "انتظار", priority: 1, conditions: [] },
      { id: "t7", from: "انتظار", to: "إنهاء", priority: 1, conditions: [{ field: "intent", op: "eq", value: "goodbye" }], reason: "إنهاء المحادثة" },
      { id: "t8", from: "انتظار", to: "فحص", priority: 2, conditions: [{ field: "event_type", op: "neq", value: "resume" }], reason: "رسالة جديدة" },
    ],
  };
}

/** Detailed demo flow (ads campaign lead qualification) — a customizable example, not real run data. */
export function demoAdsDefinition(): WorkflowDefinition {
  const t = (id: string, from: string, to: string, priority: number, conditions: Condition[], reason: string, is_default?: boolean): WorkflowTransition =>
    ({ id, from, to, priority, conditions, reason, ...(is_default ? { is_default } : {}) });
  return {
    start: "بداية", priority: 10, reevaluate_on_intent_change: true,
    triggers: { match: "all", conditions: [{ field: "event_type", op: "eq", value: "message" }] },
    nodes: [
      { id: "بداية", type: "start", label: "الترحيب وسؤال العميل عن نشاطه وهدف الحملة", actions: [{ type: "draft_reply" }, { type: "set_context", key: "stage", value: "asked_business" }] },
      { id: "انتظار_النشاط", type: "wait", label: "انتظار ذكر النشاط التجاري", timeout_minutes: 120, timeout_to: "تذكير" },
      { id: "سؤال_الميزانية", type: "action", label: "سؤال العميل عن الميزانية الشهرية المتوقعة", max_iterations: 2, loop_exit_to: "تسليم_للفريق", actions: [{ type: "draft_reply" }, { type: "set_context", key: "stage", value: "asked_budget" }] },
      { id: "انتظار_الميزانية", type: "wait", label: "انتظار ذكر الميزانية", timeout_minutes: 180, timeout_to: "تذكير" },
      { id: "طلب_الهاتف", type: "action", label: "طلب رقم التواصل لتنسيق الخطة", actions: [{ type: "draft_reply" }, { type: "set_context", key: "qualified", value: "true" }] },
      { id: "انتظار_الهاتف", type: "wait", label: "انتظار رقم الهاتف", timeout_minutes: 1440, timeout_to: "تذكير" },
      { id: "تذكير", type: "action", label: "تذكير لطيف عند انقطاع الرد", actions: [{ type: "draft_reply" }] },
      { id: "تسليم_للفريق", type: "action", label: "تسليم المحادثة لفريق المبيعات", actions: [{ type: "request_human" }, { type: "pause_auto_reply" }] },
      { id: "إنهاء", type: "exit", label: "إنهاء المسار" },
    ],
    transitions: [
      t("t1", "بداية", "انتظار_النشاط", 1, [], "بعد الترحيب ننتظر الرد", true),
      t("t2", "انتظار_النشاط", "تسليم_للفريق", 1, [{ field: "needs_human", op: "truthy" }], "العميل يطلب موظفًا"),
      t("t3", "انتظار_النشاط", "سؤال_الميزانية", 2, [], "العميل ذكر نشاطه", true),
      t("t4", "سؤال_الميزانية", "انتظار_الميزانية", 1, [], "ننتظر الميزانية", true),
      t("t5", "انتظار_الميزانية", "تسليم_للفريق", 1, [{ field: "needs_human", op: "truthy" }], "تفاوض أو استفسار معقد"),
      t("t6", "انتظار_الميزانية", "طلب_الهاتف", 2, [{ field: "has_missing_info", op: "falsy" }], "الميزانية واضحة"),
      t("t7", "انتظار_الميزانية", "سؤال_الميزانية", 3, [], "الميزانية غير واضحة — نسأل مرة أخرى", true),
      t("t8", "طلب_الهاتف", "انتظار_الهاتف", 1, [], "ننتظر الرقم", true),
      t("t9", "انتظار_الهاتف", "تسليم_للفريق", 1, [], "وصل الرقم — يتولى الفريق", true),
      t("t10", "تذكير", "إنهاء", 1, [], "إنهاء بعد التذكير", true),
      t("t11", "تسليم_للفريق", "إنهاء", 1, [], "إنهاء بعد التسليم", true),
    ],
  };
}

export function parseDefinition(v: unknown): WorkflowDefinition | null {
  if (!v || typeof v !== "object") return null;
  const d = v as Partial<WorkflowDefinition>;
  if (typeof d.start !== "string" || !Array.isArray(d.nodes) || !Array.isArray(d.transitions)) return null;
  return d as WorkflowDefinition;
}

export const WAIT_UNTIL_KEY = WAIT_KEY;

/** Due when a waiting run has a wait deadline that has passed. */
export function isTimeoutDue(status: string, ctx: Record<string, string> | null, now: number): boolean {
  const until = Number(ctx?.[WAIT_KEY] ?? 0);
  return status === "waiting" && until > 0 && until <= now;
}
export const timeoutDedupeKey = (execId: string, ctx: Record<string, string>) => `timeout:${execId}:${ctx[WAIT_KEY]}`;
