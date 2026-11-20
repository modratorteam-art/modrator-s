import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { flowDetailQuery, useSaveFlowVersion, useSetFlowActive } from "@/lib/engine";
import { flowsQuery } from "@/lib/operations";
import { FLOW_STATUS, fmtDate } from "@/lib/format";
import {
  ACTION_TYPES, CONDITION_FIELDS, demoAdsDefinition, CONDITION_OPS, parseDefinition, templateDefinition, validateDefinition,
  type Action, type Condition, type NodeType, type WorkflowDefinition,
} from "@/core/workflow";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingState, ErrorState, EmptyState, Confirm } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/flows/$id")({
  head: () => ({
    meta: [
      { title: "محرر المسار — Modrator" },
      { name: "description", content: "إنشاء خطوات المسار وشروطه وانتقالاته" },
      { property: "og:title", content: "محرر المسار — Modrator" },
      { property: "og:description", content: "إنشاء خطوات المسار وشروطه وانتقالاته" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: FlowEditor,
});

const NODE: Record<NodeType, string> = { start: "بداية", action: "إجراء", decision: "قرار", wait: "انتظار", exit: "إنهاء", goto_flow: "انتقال لمسار آخر" };
const ACTION: Record<string, string> = { draft_reply: "تجهيز رد", request_human: "طلب تدخل بشري", set_context: "حفظ قيمة في السياق", pause_auto_reply: "إيقاف الرد الآلي" };
const FIELD: Record<string, string> = { intent: "النية", intent_state: "حالة النية", confidence: "الثقة", event_type: "نوع الحدث", message: "نص الرسالة", has_missing_info: "معلومات ناقصة", context: "قيمة سياق", intent_signal: "إشارة النية", intent_changed: "تغيرت النية", previous_intent: "النية السابقة", needs_human: "يلزم تدخل بشري", loop_count: "عدد مرات دخول خطوة", timed_out: "انتهت المهلة" };
const OP: Record<string, string> = { eq: "=", neq: "≠", gte: "≥", lte: "≤", contains: "يحتوي", truthy: "نعم", falsy: "لا" };
const sel = "h-9 rounded-md border bg-background px-2 text-sm";
const empty: WorkflowDefinition = { start: "بداية", nodes: [{ id: "بداية", type: "start", label: "بداية" }], transitions: [] };
const NODE_TONE: Partial<Record<NodeType, string>> = {
  start: "border-r-primary",
  wait: "border-r-accent",
  exit: "border-r-muted-foreground",
};

function FlowEditor() {
  const { id } = Route.useParams();
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(flowDetailQuery(s, id));
  const flows = useQuery(flowsQuery(s));
  const saveV = useSaveFlowVersion(s, id);
  const setActive = useSetFlowActive(s, id);
  const [def, setDef] = useState<WorkflowDefinition>(empty);
  const current = data?.versions.find((v) => v.id === data.flow?.current_version_id);
  useEffect(() => { setDef(parseDefinition(current?.definition) ?? empty); }, [current?.id]);
  const errors = useMemo(() => validateDefinition(def), [def]);

  if (isLoading) return <LoadingState />;
  if (error || !data) return <ErrorState error={error} onRetry={() => refetch()} />;
  const flow = data.flow;
  if (!flow) return <EmptyState title="المسار غير موجود في هذا النظام" action={<Link to="/app/flows" className="text-link">العودة</Link>} />;
  const err = (e: Error) => toast.error(e.message);
  const nodeIds = def.nodes.map((n) => n.id);
  const upNode = (i: number, patch: Partial<WorkflowDefinition["nodes"][number]>) =>
    setDef({ ...def, nodes: def.nodes.map((n, k) => (k === i ? { ...n, ...patch } : n)) });
  const upTr = (i: number, patch: Partial<WorkflowDefinition["transitions"][number]>) =>
    setDef({ ...def, transitions: def.transitions.map((t, k) => (k === i ? { ...t, ...patch } : t)) });
  const renderTr = (t: WorkflowDefinition["transitions"][number], i: number) => (
    <div className="space-y-2 rounded-md border bg-muted/30 p-2">
      <div className="grid grid-cols-[auto_1fr_4rem] items-center gap-2 text-xs">
        <span>اذهب إلى ←</span>
        <select className={sel} value={t.to} onChange={(e) => upTr(i, { to: e.target.value })}>{nodeIds.map((x) => <option key={x}>{x}</option>)}</select>
        <Input dir="ltr" type="number" title="الأولوية" value={t.priority} onChange={(e) => upTr(i, { priority: Number(e.target.value) })} />
      </div>
      <Input placeholder="سبب الانتقال" value={t.reason ?? ""} onChange={(e) => upTr(i, { reason: e.target.value })} />
      <div className="flex flex-wrap items-center gap-3 text-xs">
        <select className={sel} value={t.match ?? "all"} onChange={(e) => upTr(i, { match: e.target.value as "all" | "any" })}>
          <option value="all">كل الشروط (AND)</option><option value="any">أي شرط (OR)</option>
        </select>
        <label className="flex items-center gap-1"><input type="checkbox" checked={!!t.is_default} onChange={(e) => upTr(i, { is_default: e.target.checked || undefined })} /> فرع افتراضي</label>
      </div>
      {t.conditions.map((c, k) => {
        const upC = (p: Partial<Condition>) => upTr(i, { conditions: t.conditions.map((x, z) => (z === k ? { ...x, ...p } : x)) });
        return (
          <div key={k} className="flex flex-wrap gap-1">
            <select className={sel} value={c.field} onChange={(e) => upC({ field: e.target.value as Condition["field"] })}>{CONDITION_FIELDS.map((f) => <option key={f} value={f}>{FIELD[f]}</option>)}</select>
            {c.field === "context" && <Input dir="ltr" className="w-24" placeholder="المفتاح" value={c.key ?? ""} onChange={(e) => upC({ key: e.target.value })} />}
            <select className={sel} value={c.op} onChange={(e) => upC({ op: e.target.value as Condition["op"] })}>{CONDITION_OPS.map((o) => <option key={o} value={o}>{OP[o]}</option>)}</select>
            {c.op !== "truthy" && c.op !== "falsy" && <Input dir="ltr" className="w-28" value={c.value ?? ""} onChange={(e) => upC({ value: e.target.value })} />}
            <Button size="sm" variant="ghost" onClick={() => upTr(i, { conditions: t.conditions.filter((_, z) => z !== k) })}>×</Button>
          </div>
        );
      })}
      <div className="flex gap-2">
        <Button size="sm" variant="ghost" onClick={() => upTr(i, { conditions: [...t.conditions, { field: "intent", op: "eq", value: "" }] })}>+ شرط</Button>
        <Button size="sm" variant="ghost" className="mr-auto" onClick={() => setDef({ ...def, transitions: def.transitions.filter((_, k) => k !== i) })}>حذف الانتقال</Button>
      </div>
    </div>
  );

  return (
    <div className="space-y-4">
      <Link to="/app/flows" className="text-sm text-link">← المسارات القديمة</Link>
      <p className="rounded-lg border bg-muted p-3 text-sm">هذا المسار قديم ومعروض للقراءة فقط. التوجيه يتم الآن من «بطاقات التوجيه» والمتابعة التلقائية.</p>
      <fieldset disabled className="min-w-0 space-y-4">
      <Card className="space-y-2 p-4 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg font-bold">{flow.name}</h1>
          <Badge variant={flow.status === "active" ? "default" : "secondary"}>{FLOW_STATUS[flow.status]}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">النسخة الحالية: {current ? `v${current.version} · ${fmtDate(current.created_at)}` : "لا توجد نسخة محفوظة"}</p>
        <p className="text-xs text-muted-foreground">حفظ التعديلات ينشئ نسخة جديدة؛ التنفيذات السابقة تبقى على نسختها.</p>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={saveV.isPending} onClick={() => saveV.mutate(def, {
            onSuccess: (r) => toast.success(r.errors.length ? `حُفظت v${r.version} (بها ${r.errors.length} مشكلة — لا يمكن تفعيلها)` : `حُفظت v${r.version}`), onError: err })}>حفظ نسخة جديدة</Button>
          {flow.status === "active" ? (
            <Button size="sm" variant="outline" onClick={() => setActive.mutate(false, { onSuccess: () => toast.success("تم إيقاف المسار"), onError: err })}>إيقاف</Button>
          ) : (
            <Button size="sm" variant="outline" disabled={setActive.isPending} onClick={() => setActive.mutate(true, { onSuccess: () => toast.success("تم تفعيل المسار"), onError: err })}>تفعيل</Button>
          )}
          {!data.versions.length && (
            <Confirm trigger={<Button size="sm" variant="ghost">تحميل قالب أولي</Button>} title="تحميل قالب أولي؟"
              description="قالب بسيط قابل للتخصيص — ليس نتيجة تشغيل حقيقية. لن يُحفظ حتى تضغط حفظ."
              onConfirm={() => setDef(templateDefinition())} />
          )}
          <Confirm trigger={<Button size="sm" variant="ghost">تحميل مثال تجريبي متكامل</Button>} title="تحميل مثال «تأهيل طلب حملة إعلانية»؟"
            description="يستبدل الخطوات الحالية في المحرر بمثال من 9 خطوات و11 انتقالًا. لن يُحفظ حتى تضغط حفظ."
            onConfirm={() => setDef(demoAdsDefinition())} />
        </div>
      </Card>

      <Card className="space-y-2 p-4 shadow-sm">
        <h2 className="font-semibold">التحقق من السلامة</h2>
        {errors.length === 0 ? <p className="text-sm text-brand">المسار سليم وجاهز للتفعيل بعد الحفظ.</p> :
          <ul className="list-inside list-disc text-sm text-destructive">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      </Card>

      <Card className="space-y-2 p-4 shadow-sm">
        <h2 className="font-semibold">متى يبدأ هذا المسار</h2>
        <p className="text-xs text-muted-foreground">بدون شروط = يصلح لأي محادثة. الأولوية الأقل تُفضَّل عند تطابق أكثر من مسار.</p>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Input dir="ltr" type="number" className="w-24" placeholder="الأولوية" value={def.priority ?? ""} onChange={(e) => setDef({ ...def, priority: e.target.value ? Number(e.target.value) : undefined })} />
          <select className={sel} value={def.triggers?.match ?? "all"} onChange={(e) => setDef({ ...def, triggers: { conditions: def.triggers?.conditions ?? [], match: e.target.value as "all" | "any" } })}>
            <option value="all">كل الشروط (AND)</option><option value="any">أي شرط (OR)</option>
          </select>
          <label className="flex items-center gap-1"><input type="checkbox" checked={def.reevaluate_on_intent_change !== false} onChange={(e) => setDef({ ...def, reevaluate_on_intent_change: e.target.checked ? undefined : false })} /> إعادة التقييم عند تغير النية</label>
        </div>
        {(def.triggers?.conditions ?? []).map((c, k) => {
          const conds = def.triggers!.conditions;
          const upC = (p: Partial<Condition>) => setDef({ ...def, triggers: { ...def.triggers!, conditions: conds.map((x, z) => (z === k ? { ...x, ...p } : x)) } });
          return (
            <div key={k} className="flex flex-wrap gap-1">
              <select className={sel} value={c.field} onChange={(e) => upC({ field: e.target.value as Condition["field"] })}>{CONDITION_FIELDS.map((f) => <option key={f} value={f}>{FIELD[f]}</option>)}</select>
              <select className={sel} value={c.op} onChange={(e) => upC({ op: e.target.value as Condition["op"] })}>{CONDITION_OPS.map((o) => <option key={o} value={o}>{OP[o]}</option>)}</select>
              {c.op !== "truthy" && c.op !== "falsy" && <Input dir="ltr" className="w-28" value={c.value ?? ""} onChange={(e) => upC({ value: e.target.value })} />}
              <Button size="sm" variant="ghost" onClick={() => setDef({ ...def, triggers: { ...def.triggers!, conditions: conds.filter((_, z) => z !== k) } })}>×</Button>
            </div>
          );
        })}
        <Button size="sm" variant="ghost" onClick={() => setDef({ ...def, triggers: { match: def.triggers?.match, conditions: [...(def.triggers?.conditions ?? []), { field: "intent", op: "eq", value: "" }] } })}>+ شرط تشغيل</Button>
      </Card>

      <Card className="space-y-3 p-4 shadow-sm">
        <h2 className="font-semibold">الخطوات وانتقالاتها</h2>
        <p className="text-xs text-muted-foreground">كل خطوة وتحتها الانتقالات الخارجة منها. يُختار أول انتقال حسب الأولوية تتحقق شروطه، والفرع الافتراضي يُستخدم فقط إذا لم يتحقق غيره.</p>
        {def.nodes.map((n, i) => (
          <div key={i} className={`space-y-2 rounded-lg border border-r-4 p-3 ${NODE_TONE[n.type] ?? ""}`}>
            <div className="flex items-center gap-2 text-sm">
              <span className="rounded bg-muted px-2 py-0.5 font-mono text-xs">{i + 1}</span>
              <span className="font-semibold">{n.label || n.id}</span>
              <span className="rounded-full border px-2 py-0.5 text-xs">{NODE[n.type]}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input dir="ltr" placeholder="المعرّف" value={n.id} onChange={(e) => upNode(i, { id: e.target.value.replace(/\s/g, "_") })} />
              <select className={sel} value={n.type} onChange={(e) => upNode(i, { type: e.target.value as NodeType })}>
                {Object.entries(NODE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <Input placeholder="الوصف" value={n.label} onChange={(e) => upNode(i, { label: e.target.value })} />
              <Input placeholder="الحلقة (اختياري)" value={n.loop ?? ""} onChange={(e) => upNode(i, { loop: e.target.value || undefined })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input dir="ltr" type="number" min={1} placeholder="حد التكرار" value={n.max_iterations ?? ""} onChange={(e) => upNode(i, { max_iterations: e.target.value ? Number(e.target.value) : undefined })} />
              <select className={sel} value={n.loop_exit_to ?? ""} onChange={(e) => upNode(i, { loop_exit_to: e.target.value || undefined })}>
                <option value="">عند تجاوز الحد: إيقاف آمن</option>
                {nodeIds.map((x) => <option key={x} value={x}>الخروج إلى {x}</option>)}
              </select>
              {n.type === "wait" && <>
                <Input dir="ltr" type="number" min={1} placeholder="مهلة بالدقائق" value={n.timeout_minutes ?? ""} onChange={(e) => upNode(i, { timeout_minutes: e.target.value ? Number(e.target.value) : undefined })} />
                <select className={sel} value={n.timeout_to ?? ""} onChange={(e) => upNode(i, { timeout_to: e.target.value || undefined })}>
                  <option value="">عند انتهاء المهلة…</option>
                  {nodeIds.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
              </>}
            </div>
            {n.type === "goto_flow" && (
              <select className={`${sel} w-full`} value={n.target_flow_id ?? ""} onChange={(e) => upNode(i, { target_flow_id: e.target.value || undefined })}>
                <option value="">اختر المسار الهدف</option>
                {(flows.data ?? []).filter((f) => f.id !== flow.id).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            )}
            {(n.type === "start" || n.type === "action") && (
              <div className="space-y-1">
                {(n.actions ?? []).map((a, k) => (
                  <div key={k} className="flex gap-1">
                    <select className={sel} value={a.type} onChange={(e) => upNode(i, { actions: n.actions!.map((x, z) => (z === k ? { ...x, type: e.target.value as Action["type"] } : x)) })}>
                      {ACTION_TYPES.map((t) => <option key={t} value={t}>{ACTION[t]}</option>)}
                    </select>
                    {a.type === "set_context" && <>
                      <Input dir="ltr" placeholder="المفتاح" value={a.key ?? ""} onChange={(e) => upNode(i, { actions: n.actions!.map((x, z) => (z === k ? { ...x, key: e.target.value } : x)) })} />
                      <Input placeholder="القيمة" value={a.value ?? ""} onChange={(e) => upNode(i, { actions: n.actions!.map((x, z) => (z === k ? { ...x, value: e.target.value } : x)) })} />
                    </>}
                    <Button size="sm" variant="ghost" onClick={() => upNode(i, { actions: n.actions!.filter((_, z) => z !== k) })}>×</Button>
                  </div>
                ))}
                <Button size="sm" variant="ghost" onClick={() => upNode(i, { actions: [...(n.actions ?? []), { type: "draft_reply" }] })}>+ إجراء</Button>
              </div>
            )}
            <div className="flex gap-2">
              <label className="flex items-center gap-1 text-xs"><input type="radio" checked={def.start === n.id} onChange={() => setDef({ ...def, start: n.id })} /> نقطة البداية</label>
              <Button size="sm" variant="ghost" className="mr-auto" onClick={() => setDef({ ...def, nodes: def.nodes.filter((_, k) => k !== i) })}>حذف الخطوة</Button>
            </div>
            <div className="space-y-2 border-t pt-2 pr-4">
              <div className="text-xs font-semibold text-muted-foreground">↳ الانتقالات من هذه الخطوة</div>
              {n.type === "exit" && <p className="text-xs text-muted-foreground">خطوة إنهاء — لا تحتاج انتقالات.</p>}
              {def.transitions.map((t, ti) => (t.from === n.id ? <div key={ti}>{renderTr(t, ti)}</div> : null))}
              {n.type !== "exit" && (
                <Button size="sm" variant="outline" onClick={() => setDef({ ...def, transitions: [...def.transitions, { id: `t${Date.now()}`, from: n.id, to: n.id, priority: def.transitions.filter((x) => x.from === n.id).length + 1, conditions: [] }] })}>+ انتقال من هذه الخطوة</Button>
              )}
            </div>
          </div>
        ))}
        <Button size="sm" variant="outline" onClick={() => setDef({ ...def, nodes: [...def.nodes, { id: `n${def.nodes.length + 1}`, type: "action", label: "" }] })}>+ خطوة</Button>
      </Card>

      {def.transitions.some((t) => !nodeIds.includes(t.from)) && (
        <Card className="space-y-3 border-destructive/40 p-4 shadow-sm">
          <h2 className="font-semibold">انتقالات من خطوات غير موجودة</h2>
          <p className="text-xs text-muted-foreground">هذه الانتقالات تخرج من خطوة محذوفة أو تغيّر معرّفها. اختر لها خطوة صحيحة أو احذفها.</p>
          {def.transitions.map((t, i) => (!nodeIds.includes(t.from) ? (
            <div key={i} className="space-y-2">
              <select className={sel} value="" onChange={(e) => upTr(i, { from: e.target.value })}>
                <option value="">من: {t.from} (غير موجودة)</option>
                {nodeIds.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
              {renderTr(t, i)}
            </div>
          ) : null))}
        </Card>
      )}

      {data.versions.length > 0 && (
        <Card className="space-y-1 p-4 shadow-sm">
          <h2 className="font-semibold">النسخ</h2>
          {data.versions.map((v) => <p key={v.id} className="text-sm">v{v.version} · {fmtDate(v.created_at)}{v.id === flow.current_version_id ? " · الحالية" : ""}</p>)}
        </Card>
      )}
      </fieldset>
    </div>
  );
}
