import { createFileRoute, Link, useBlocker } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Download, Link2, Minus, Plus, Redo2, Save, Trash2, Undo2 } from "lucide-react";
import { useArchitecture, useSaveArchitecture } from "@/lib/architecture";
import { useScope } from "@/lib/scope";
// Rows are dynamic DB records; typed loosely so property access stays readable.
/* eslint-disable @typescript-eslint/no-explicit-any */
type ArchRow = any;
type ArchitectureData = { version: any; stages: any[]; paths: any[]; lines: any[]; nodes: any[]; fields: any[]; sources: any[]; connections: any[]; inputs: any[]; outputs: any[]; nodeSources: any[] };
import { emptyEdits, initHistory, pendingCount, pushHistory, redo, undo, type EditState, type History, type NodePatch } from "@/core/architecture/history";
import { PublishButton, SandboxPanel } from "@/components/app/architecture-sandbox";
import { ioRows } from "@/core/architecture/content";
import { LIVE_STATUS } from "@/core/runtime/guards";
import { LoadingState, ErrorState, PageHeader } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const STAGE_TONE: Record<string, string> = { A: "#6366f1", B: "#0ea5e9", C: "#10b981", D: "#14b8a6", E: "#ef4444", F: "#f59e0b", G: "#8b5cf6", H: "#ec4899", K: "#f97316", U: "#64748b" };

export const Route = createFileRoute("/_authenticated/app/architecture")({
  head: () => ({ meta: [{ title: "معمارية الرد الآلي — Modrator" }, { name: "description", content: "إدارة وتوثيق معمارية الرد الآلي" }, { property: "og:title", content: "معمارية الرد الآلي — Modrator" }, { property: "og:description", content: "إدارة وتوثيق واختبار معمارية الرد الآلي في حسابك." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  component: ArchitecturePage,
});

const NW = 220, NH = 54, PAD = 40;

function ArchitecturePage() {
  const q = useArchitecture();
  if (q.isLoading) return <div className="p-6"><LoadingState rows={6} /></div>;
  if (q.error || !q.data) return <div className="p-6"><ErrorState error={q.error} onRetry={() => q.refetch()} /></div>;
  return <Editor key={q.data.version.id} data={q.data} />;
}

function Editor({ data }: { data: ArchitectureData }) {
  const scope = useScope();
  const storeKey = `arch-draft:${scope.workspaceId}:${data.version.id}`;
  const [hist, setHist] = useState<History<EditState>>(() => initHistory(emptyEdits()));
  const edits = hist.present;
  const dirty = pendingCount(edits);
  const save = useSaveArchitecture();
  const [selected, setSelected] = useState<string | null>(null);
  const [linkFrom, setLinkFrom] = useState<string | null>(null);
  const [conflicts, setConflicts] = useState<{ id: string; code: string }[]>([]);
  const [recovery, setRecovery] = useState<EditState | null>(null);

  // restore a local draft left by an interrupted session
  useEffect(() => {
    try { const raw = sessionStorage.getItem(storeKey); if (raw) { const e = JSON.parse(raw) as EditState; if (pendingCount(e)) setRecovery(e); } } catch { /* ignore */ }
  }, [storeKey]);
  useEffect(() => { try { dirty ? sessionStorage.setItem(storeKey, JSON.stringify(edits)) : sessionStorage.removeItem(storeKey); } catch { /* ignore */ } }, [edits, dirty, storeKey]);
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h); return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);
  useBlocker({ shouldBlockFn: () => dirty > 0 && !window.confirm("لديك تعديلات غير محفوظة. هل تريد المغادرة؟"), enableBeforeUnload: false });

  const commit = useCallback((f: (e: EditState) => EditState) => setHist((h) => pushHistory(h, f(h.present))), []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      const t = e.target as HTMLElement; if (t.closest("input,textarea")) return;
      if (e.key.toLowerCase() === "z" && !e.shiftKey) { e.preventDefault(); setHist(undo); }
      else if (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey)) { e.preventDefault(); setHist(redo); }
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);

  const nodes = useMemo(() => data.nodes.map((n) => { const p = edits.nodes[n.id] ?? {}; const ds = n.display_settings ?? {};
    return { ...n, ...p, x: p.x ?? ds.x ?? 0, y: p.y ?? ds.y ?? 0 } as ArchRow & { x: number; y: number }; }), [data.nodes, edits.nodes]);
  const connections = useMemo(() => [...data.connections.filter((c) => !edits.removedConnections.includes(c.id)), ...edits.addedConnections], [data.connections, edits]);
  const byId = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const stageCode = useMemo(() => new Map(data.stages.map((s) => [s.id, s.stage_code as string])), [data.stages]);

  const patchNode = (id: string, p: NodePatch, record = true) => {
    const f = (e: EditState) => ({ ...e, nodes: { ...e.nodes, [id]: { ...(e.nodes[id] ?? {}), ...p } } });
    record ? commit(f) : setHist((h) => ({ ...h, present: f(h.present) }));
  };
  const removeConn = (id: string) => commit((e) => e.addedConnections.some((c) => c.id === id)
    ? { ...e, addedConnections: e.addedConnections.filter((c) => c.id !== id) } : { ...e, removedConnections: [...e.removedConnections, id] });
  const onNodeClick = (id: string) => {
    if (linkFrom) {
      if (linkFrom !== id && !connections.some((c) => c.source_node_id === linkFrom && c.target_node_id === id))
        commit((e) => ({ ...e, addedConnections: [...e.addedConnections, { id: `new-${crypto.randomUUID()}`, source_node_id: linkFrom, target_node_id: id, connection_type: "direct", connection_label: null }] }));
      setLinkFrom(null); return;
    }
    setSelected(id);
  };

  const doSave = async (force = false) => {
    const payload = {
      versionId: data.version.id, force,
      nodes: Object.entries(edits.nodes).map(([id, patch]) => ({ id, expectedUpdatedAt: data.nodes.find((n) => n.id === id)!.updated_at, patch: patch as any })),
      addedConnections: edits.addedConnections.map(({ id: _id, ...c }) => c),
      removedConnections: edits.removedConnections,
    };
    try {
      const r = await save.mutateAsync(payload);
      if (!r.ok) { setConflicts(r.conflicts); return; }
      sessionStorage.removeItem(storeKey); setConflicts([]); setHist(initHistory(emptyEdits())); toast.success("تم حفظ التعديلات");
    } catch (e) { toast.error(`تعذر الحفظ: ${e instanceof Error ? e.message : "خطأ غير معروف"}`); }
  };
  const exportDraft = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(edits, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = `architecture-draft-${data.version.version_number}.json`; a.click(); URL.revokeObjectURL(url);
  };

  const sel = selected ? byId.get(selected) : undefined;
  const statusLabel = data.version.status === "draft" ? "مسودة غير معتمدة" : data.version.status === LIVE_STATUS ? "تعمل الآن وترد على العملاء" : "مؤرشفة";

  return (
    <div className="space-y-4 p-4 md:p-6">
      <PageHeader
        title="معمارية الرد الآلي"
        subtitle={`${data.version.name} — نسخة ${data.version.version_number}`}
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/app/guidance-architecture">معمارية إنشاء البطاقات</Link>
          </Button>
        }
      />
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3">
        <Badge variant="secondary">{statusLabel}</Badge>
        {dirty > 0
          ? <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">{dirty} تعديل غير محفوظ</Badge>
          : <Badge variant="outline" className="text-muted-foreground">كل التعديلات محفوظة</Badge>}
        <div className="ms-auto flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setHist(undo)} disabled={!hist.past.length} aria-label="تراجع"><Undo2 className="size-4" /></Button>
          <Button size="sm" variant="outline" onClick={() => setHist(redo)} disabled={!hist.future.length} aria-label="إعادة"><Redo2 className="size-4" /></Button>
          {dirty > 0 && <Button size="sm" variant="outline" onClick={exportDraft}><Download className="size-4" />تصدير احتياطي</Button>}
          <PublishButton versionId={data.version.id} status={data.version.status} />
          <Button size="sm" onClick={() => doSave()} disabled={!dirty || save.isPending || data.version.is_locked}><Save className="size-4" />{save.isPending ? "جارٍ الحفظ…" : "حفظ التعديلات"}</Button>
        </div>
      </div>

      <SandboxPanel />


      <div className="hidden md:block">
        <Canvas nodes={nodes} connections={connections} byId={byId} stageCode={stageCode} linkFrom={linkFrom}
          onNodeClick={onNodeClick} onMove={(id, x, y, rec) => patchNode(id, { x, y }, rec)} />
      </div>
      <div className="md:hidden"><MobileTree data={data} nodes={nodes} onPick={setSelected} /></div>

      <Accordion type="single" collapsible className="rounded-xl border bg-card px-4">
        <AccordionItem value="fields" className="border-b-0">
          <AccordionTrigger>مواصفات البيانات المرجعية (C22–C34) ومصادرها</AccordionTrigger>
          <AccordionContent>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {data.fields.map((f) => { const src = data.sources.find((s) => s.id === f.primary_data_source_id);
                return <div key={f.id} className="rounded-lg border border-dashed border-violet-300 bg-violet-50/60 p-2 text-sm dark:bg-violet-950/20">
                  <span className="font-mono text-xs text-violet-700">{f.field_code}</span> {f.field_name}
                  <p className="text-xs text-muted-foreground">{f.field_category === "product_data" ? "بيانات منتج" : "بيانات متغير"} · {f.data_type} · المصدر {src?.source_code} {src?.source_name}</p>
                </div>; })}
            </div>
            <h3 className="mt-4 mb-2 text-sm font-semibold">مصادر البيانات</h3>
            <div className="flex flex-wrap gap-2">{data.sources.map((s) => <Badge key={s.id} variant="outline">{s.source_code} · {s.source_name}</Badge>)}</div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>

      <Sheet open={!!sel} onOpenChange={(o) => !o && setSelected(null)}>
        <SheetContent side="left" className="w-full overflow-y-auto sm:max-w-lg">
          {sel && <NodePanel node={sel} data={data} connections={connections} byId={byId}
            onPatch={(p) => patchNode(sel.id, p)} onRemoveConn={removeConn}
            onStartLink={() => { setLinkFrom(sel.id); setSelected(null); toast.info("اختر النقطة الهدف على اللوحة"); }} />}
        </SheetContent>
      </Sheet>

      <Dialog open={conflicts.length > 0} onOpenChange={(o) => !o && setConflicts([])}>
        <DialogContent>
          <DialogHeader><DialogTitle>تعارض في التعديلات</DialogTitle></DialogHeader>
          <p className="text-sm">تغيرت هذه النقاط من جلسة أخرى أثناء تعديلك: {conflicts.map((c) => c.code).join("، ")}</p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={exportDraft}>تصدير نسختي كملف</Button>
            <Button variant="outline" onClick={() => { setConflicts([]); window.location.reload(); }}>تحميل أحدث نسخة</Button>
            <Button onClick={() => doSave(true)}>اعتماد تعديلاتي فوقها</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!recovery} onOpenChange={(o) => !o && setRecovery(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>تعديلات غير محفوظة من جلسة سابقة</DialogTitle></DialogHeader>
          <p className="text-sm">وُجدت {recovery ? pendingCount(recovery) : 0} تعديلات لم تُحفظ. هل تريد استعادتها؟</p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { sessionStorage.removeItem(storeKey); setRecovery(null); }}>تجاهل</Button>
            <Button onClick={() => { setHist(() => initHistory(recovery!)); setRecovery(null); }}>استعادة</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type N = ArchRow & { x: number; y: number };

function Canvas({ nodes, connections, byId, stageCode, linkFrom, onNodeClick, onMove }: {
  nodes: N[]; connections: ArchRow[]; byId: Map<string, N>; stageCode: Map<string, string>; linkFrom: string | null;
  onNodeClick: (id: string) => void; onMove: (id: string, x: number, y: number, record: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 0.8 });
  const viewRef = useRef(view); viewRef.current = view;
  const maxX = Math.max(0, ...nodes.map((n) => n.x));
  const sx = (n: N) => PAD + maxX - n.x; // right-to-left flow
  const drag = useRef<{ id: string | undefined; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null>(null);

  useEffect(() => {
    const el = ref.current; if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current; const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
      const k = Math.min(2.5, Math.max(0.25, v.k * Math.exp(-dy * 0.0015)));
      const r = el.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top; const f = k / v.k;
      setView({ k, x: px - (px - v.x) * f, y: py - (py - v.y) * f });
    };
    el.addEventListener("wheel", onWheel, { passive: false }); return () => el.removeEventListener("wheel", onWheel);
  }, []);
  const zoomBy = (f: number) => { const el = ref.current; if (!el) return; const r = el.getBoundingClientRect(); const px = r.width / 2, py = r.height / 2;
    setView((v) => { const k = Math.min(2.5, Math.max(0.25, v.k * f)); const ff = k / v.k; return { k, x: px - (px - v.x) * ff, y: py - (py - v.y) * ff }; }); };

  const onDown = (e: React.PointerEvent, id?: string) => {
    e.stopPropagation(); (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const n = id ? byId.get(id) : undefined;
    drag.current = { id, sx: e.clientX, sy: e.clientY, ox: n ? n.x : view.x, oy: n ? n.y : view.y, moved: false };
  };
  const onMoveP = (e: React.PointerEvent) => {
    const d = drag.current; if (!d) return;
    const dx = e.clientX - d.sx, dy = e.clientY - d.sy;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved && d.id) onMove(d.id, d.ox, d.oy, true); // snapshot for undo
    d.moved = true;
    if (d.id) onMove(d.id, Math.round(d.ox - dx / view.k), Math.round(d.oy + dy / view.k), false);
    else setView((v) => ({ ...v, x: d.ox + dx, y: d.oy + dy }));
  };
  const onUp = () => { const d = drag.current; drag.current = null; if (d?.id && !d.moved) onNodeClick(d.id); };

  return (
    <div className="relative h-[70vh] overflow-hidden rounded-xl border bg-[radial-gradient(circle,hsl(var(--border))_1px,transparent_1px)] bg-[size:20px_20px] bg-muted/30"
      ref={ref} dir="ltr" style={{ touchAction: "none" }} onPointerDown={(e) => onDown(e)} onPointerMove={onMoveP} onPointerUp={onUp}>
      <svg className="absolute inset-0 h-full w-full">
        <defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#94a3b8" /></marker></defs>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {connections.map((c) => { const a = byId.get(c.source_node_id), b = byId.get(c.target_node_id); if (!a || !b) return null;
            const x1 = sx(a), y1 = a.y + NH / 2, x2 = sx(b) + NW, y2 = b.y + NH / 2; const mx = (x1 + x2) / 2;
            const back = x2 > x1; const p = back ? `M${x1} ${y1} C${x1 - 60} ${y1} ${x2 + 60} ${y2} ${x2} ${y2}` : `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
            return <path key={c.id} d={p} fill="none" stroke={c.connection_type === "conditional" ? "#f59e0b" : "#94a3b8"} strokeDasharray={c.connection_type === "conditional" ? "5 4" : undefined} strokeWidth={1.5} markerEnd="url(#arr)" />; })}
          {nodes.map((n) => { const st = stageCode.get(n.stage_id) ?? "?"; const tone = STAGE_TONE[st] ?? "#64748b";
            return <g key={n.id} transform={`translate(${sx(n)} ${n.y})`} onPointerDown={(e) => onDown(e, n.id)} className="cursor-pointer">
              <rect width={NW} height={NH} rx={10} fill="white" stroke={linkFrom === n.id ? "#2563eb" : tone} strokeWidth={linkFrom === n.id ? 3 : 1.5} />
              <rect width={6} height={NH} rx={3} x={NW - 6} fill={tone} />
              <text x={NW - 14} y={22} textAnchor="end" fontSize={13} fontWeight={700} fill="#0f172a" direction="rtl">{String(n.node_name).slice(0, 26)}</text>
              <text x={NW - 14} y={42} textAnchor="end" fontSize={11} fill="#64748b" direction="rtl">{n.node_code} · {n.node_type} · {n.execution_type}</text>
            </g>; })}
        </g>
      </svg>
      <div className="absolute bottom-3 left-3 flex gap-1">
        <Button size="icon" variant="outline" onClick={() => zoomBy(1.2)} aria-label="تكبير"><Plus className="size-4" /></Button>
        <Button size="icon" variant="outline" onClick={() => zoomBy(1 / 1.2)} aria-label="تصغير"><Minus className="size-4" /></Button>
      </div>
      {linkFrom && <div className="absolute top-3 left-1/2 -translate-x-1/2 rounded-full bg-blue-600 px-4 py-1 text-sm text-white" dir="rtl">اختر النقطة الهدف للربط</div>}
    </div>
  );
}

function MobileTree({ data, nodes, onPick }: { data: ArchitectureData; nodes: N[]; onPick: (id: string) => void }) {
  return (
    <Accordion type="multiple" className="space-y-2">
      {data.stages.map((s) => (
        <AccordionItem key={s.id} value={s.id} className="rounded-xl border bg-card px-3">
          <AccordionTrigger><span><span className="font-mono text-xs text-muted-foreground">{s.stage_code}</span> {s.stage_name}</span></AccordionTrigger>
          <AccordionContent className="space-y-1">
            {nodes.filter((n) => n.stage_id === s.id).map((n) => (
              <button key={n.id} onClick={() => onPick(n.id)} className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-right text-sm">
                <span className="min-w-0 truncate">{n.node_name}</span><span className="shrink-0 font-mono text-xs text-muted-foreground">{n.node_code}</span>
              </button>))}
          </AccordionContent>
        </AccordionItem>))}
    </Accordion>
  );
}

function NodePanel({ node, data, connections, byId, onPatch, onRemoveConn, onStartLink }: {
  node: N; data: ArchitectureData; connections: ArchRow[]; byId: Map<string, N>;
  onPatch: (p: NodePatch) => void; onRemoveConn: (id: string) => void; onStartLink: () => void;
}) {
  const line = data.lines.find((l) => l.id === node.line_id); const path = data.paths.find((p) => p.id === node.path_id);
  const inputs = data.inputs.filter((i) => i.node_id === node.id); const outputs = data.outputs.filter((o) => o.node_id === node.id);
  const srcs = data.nodeSources.filter((s) => s.node_id === node.id).map((s) => data.sources.find((x) => x.id === s.data_source_id)).filter(Boolean);
  const out = connections.filter((c) => c.source_node_id === node.id); const inc = connections.filter((c) => c.target_node_id === node.id);
  const field = (label: string, key: keyof NodePatch, area = false) => (
    <label className="block space-y-1 text-sm"><span className="font-medium">{label}</span>
      {area ? <Textarea defaultValue={(node[key as string] as string) ?? ""} onBlur={(e) => e.target.value !== (node[key as string] ?? "") && onPatch({ [key]: e.target.value || null })} rows={3} />
        : <Input defaultValue={(node[key as string] as string) ?? ""} onBlur={(e) => e.target.value !== (node[key as string] ?? "") && onPatch({ [key]: e.target.value })} />}
    </label>);
  const ioSection = (title: string, rows: { label: string; value: string }[], linked: { label: string; value: string }[]) => (
    <section><h4 className="mb-1 text-sm font-semibold">{title}</h4>
      {rows.length || linked.length ? <ul className="space-y-1 text-xs">
        {rows.map((r) => <li key={r.label} className="flex justify-between gap-2 rounded border px-2 py-1"><span className="font-medium">{r.label}</span><span className="text-muted-foreground">{r.value}</span></li>)}
        {linked.map((r, i) => <li key={`f${i}`} className="flex justify-between gap-2 rounded border border-dashed px-2 py-1"><span>{r.label}</span><span className="text-muted-foreground">{r.value}</span></li>)}
      </ul> : <p className="text-xs text-muted-foreground">لا توجد</p>}
    </section>);
  const connRow = (c: ArchRow, other: string) => (
    <li key={c.id} className="flex items-center justify-between rounded border px-2 py-1 text-xs">
      <span>{byId.get(other)?.node_code} {byId.get(other)?.node_name}{c.connection_type === "conditional" ? " (شرطي)" : ""}</span>
      <Button size="icon" variant="ghost" className="size-7" onClick={() => onRemoveConn(c.id)} aria-label="حذف الربط"><Trash2 className="size-3.5" /></Button>
    </li>);
  return (
    <div className="space-y-4" key={node.id}>
      <SheetHeader><SheetTitle>{node.node_code} — {node.node_name}</SheetTitle></SheetHeader>
      <p className="text-xs text-muted-foreground">{path ? `${path.path_code} ${path.path_name}` : ""}{line ? ` · ${line.line_code} ${line.line_name}` : ""}</p>
      {field("اسم النقطة", "node_name")}
      {field("نوع النقطة", "node_type")}
      <label className="block space-y-1 text-sm"><span className="font-medium">نوع التنفيذ</span>
        <select className="w-full rounded-md border bg-background px-2 py-2" value={node.execution_type} onChange={(e) => onPatch({ execution_type: e.target.value })}>
          {["AI", "Code", "Both", "Manual"].map((x) => <option key={x}>{x}</option>)}</select></label>
      {field("الفلسفة", "philosophy", true)}
      {field("الوصف", "description", true)}
      {field("هدف الذكاء الاصطناعي", "ai_objective", true)}
      {field("تعليمات الذكاء الاصطناعي", "ai_instructions", true)}
      {ioSection("المدخلات", ioRows(node["input_format"]), inputs.map((i) => ({ label: i.input_name, value: i.source_reference })))}
      {ioSection("المخرجات", ioRows(node["output_format"]), outputs.map((o) => ({ label: o.output_name, value: o.data_format })))}
      <section><h4 className="mb-1 text-sm font-semibold">مصادر البيانات</h4><div className="flex flex-wrap gap-1">{srcs.length ? srcs.map((s) => <Badge key={s!.id} variant="outline">{s!.source_code} {s!.source_name}</Badge>) : <span className="text-xs text-muted-foreground">لا توجد</span>}</div></section>
      <section><h4 className="mb-1 text-sm font-semibold">يستقبل من</h4><ul className="space-y-1">{inc.map((c) => connRow(c, c.source_node_id))}</ul></section>
      <section><h4 className="mb-1 text-sm font-semibold">ينتقل إلى</h4><ul className="space-y-1">{out.map((c) => connRow(c, c.target_node_id))}</ul>
        <Button size="sm" variant="outline" className="mt-2" onClick={onStartLink}><Link2 className="size-4" />إضافة ربط جديد</Button></section>
    </div>
  );
}
