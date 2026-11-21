// Knowledge proposals awaiting approval + history + versions, shown inside the smart assistant page.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { knowledgeProposalsQuery, knowledgeVersionsQuery, diffFields, proposalView, type KProposal } from "@/lib/knowledge-review";
import { approveKnowledgeProposal, rejectKnowledgeProposal, rollbackKnowledgeVersion } from "@/lib/knowledge.functions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, EmptyState, Confirm } from "@/components/app/states";

const ACTION: Record<string, string> = { create: "إضافة", update: "تعديل", merge: "دمج", split: "تقسيم", deprecate: "إيقاف", schema_change: "تغيير حقول" };
const NATURE: Record<string, string> = { confirmed: "مؤكد", system: "من النظام", inferred: "استنتاج", incomplete: "ناقص" };

export function KnowledgeApprovals() {
  const s = useScope();
  const [tab, setTab] = useState<"open" | "done" | "versions">("open");
  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={tab === "open" ? "default" : "outline"} onClick={() => setTab("open")}>بانتظار الاعتماد</Button>
        <Button size="sm" variant={tab === "done" ? "default" : "outline"} onClick={() => setTab("done")}>تم التعامل معها</Button>
        <Button size="sm" variant={tab === "versions" ? "default" : "outline"} onClick={() => setTab("versions")}>سجل النسخ</Button>
      </div>
      {tab === "versions" ? <Versions /> : <Proposals open={tab === "open"} key={tab + s.workspaceId} />}
    </Card>
  );
}

function Proposals({ open }: { open: boolean }) {
  const s = useScope();
  const q = useQuery(knowledgeProposalsQuery(s, open));
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data?.length) return <EmptyState title={open ? "لا توجد مقترحات تنتظر اعتمادك" : "لا يوجد سجل بعد"} />;
  return <div className="space-y-3">{q.data.map((p) => <ProposalCard key={p.id} p={p} open={open} />)}</div>;
}

function ProposalCard({ p, open }: { p: KProposal; open: boolean }) {
  const s = useScope();
  const qc = useQueryClient();
  const approve = useServerFn(approveKnowledgeProposal);
  const reject = useServerFn(rejectKnowledgeProposal);
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(() => JSON.stringify(p.proposed_payload, null, 2));
  const [busy, setBusy] = useState(false);
  const diff = diffFields(p.base_snapshot, p.proposed_payload);
  const view = proposalView(p);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر التنفيذ"); }
    finally { setBusy(false); await qc.invalidateQueries({ queryKey: ["knowledge-proposals"] }); await qc.invalidateQueries({ queryKey: ["knowledge-versions"] }); }
  };
  const doApprove = () => run(async () => {
    let payload: Record<string, unknown> | null = null;
    if (edit) { try { payload = JSON.parse(draft); } catch { throw new Error("صيغة التعديل غير صحيحة"); } }
    const r = await approve({ data: { workspaceId: s.workspaceId, proposalId: p.id, payload } });
    if (r.status === "conflict") throw new Error("تغيّرت البيانات الرسمية منذ إنشاء المقترح؛ تم وضعه في حالة تعارض");
  }, "تم الاعتماد");

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge>{ACTION[p.action_type] ?? p.action_type}</Badge>
        <Badge variant="outline">{p.target_source_type}</Badge>
        {p.status === "conflict" ? <Badge variant="destructive">تعارض</Badge> : !open ? <Badge variant="secondary">{p.status === "approved" ? "معتمد" : "مرفوض"}</Badge> : null}
        <span className="text-xs text-muted-foreground">{new Date(p.created_at).toLocaleString("ar-EG")}</span>
      </div>
      {p.reason_context ? <p className="text-sm"><b>السبب: </b>{p.reason_context}</p> : null}
      {p.impact ? <p className="text-sm"><b>الأثر: </b>{p.impact}</p> : null}
      {p.facts?.length ? <ul className="space-y-1 text-sm">{p.facts.map((f, i) => <li key={i}><Badge variant="outline" className="me-2">{NATURE[f.nature] ?? f.nature}</Badge>{f.text}</li>)}</ul> : null}
      {view.kind === "diff" ? (
      <div className="space-y-2">
        {diff.map((d) => (
          <div key={d.key} className="grid gap-2 rounded-md border p-2 text-sm md:grid-cols-[120px_1fr_1fr]">
            <b>{d.key}</b>
            <p className="whitespace-pre-wrap bg-destructive/10 p-1 line-through">{d.before || "—"}</p>
            <p className="whitespace-pre-wrap bg-primary/10 p-1">{d.after || "—"}</p>
          </div>
        ))}
      </div>
      ) : <AdvancedView view={view} />}
      {open ? (
        <>
          {edit ? <Textarea dir="ltr" rows={6} value={draft} onChange={(e) => setDraft(e.target.value)} /> : null}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy} onClick={doApprove}>{edit ? "اعتماد بعد التعديل" : "اعتماد"}</Button>
            <Button disabled={busy} variant="outline" onClick={() => setEdit((v) => !v)}>{edit ? "إلغاء التعديل" : "تعديل"}</Button>
            <Button disabled={busy} variant="ghost" onClick={() => run(() => reject({ data: { workspaceId: s.workspaceId, proposalId: p.id } }), "تم الرفض")}>رفض</Button>
          </div>
        </>
      ) : null}
    </Card>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return <div className="grid grid-cols-[110px_1fr] gap-2 text-sm"><span className="text-muted-foreground">{k}</span><span className="whitespace-pre-wrap break-words">{v || "—"}</span></div>;
}

function AdvancedView({ view }: { view: Exclude<ReturnType<typeof proposalView>, { kind: "diff" }> }) {
  if (view.kind === "split") return (
    <div className="space-y-2">
      <p className="text-sm font-medium">ستُقسَّم البطاقة إلى {view.parts.length} بطاقات جديدة، وتُؤرشف الأصلية:</p>
      <div className="grid gap-2 md:grid-cols-2">
        {view.parts.map((x, i) => (
          <div key={i} className="space-y-1 rounded-md border bg-primary/5 p-3">
            <Badge variant="outline">جزء {i + 1}</Badge>
            <Row k="العنوان" v={x.title} /><Row k="المحتوى" v={x.description} />{x.purpose ? <Row k="الهدف" v={x.purpose} /> : null}
          </div>
        ))}
      </div>
    </div>
  );
  if (view.kind === "merge") return (
    <div className="grid gap-2 md:grid-cols-2">
      <div className="space-y-1 rounded-md border bg-primary/5 p-3">
        <Badge>البطاقة المستهدفة (تبقى)</Badge>
        <p className="font-mono text-xs text-muted-foreground" dir="ltr">{view.targetId ?? "—"}</p>
        <p className="pt-1 text-sm font-medium">المحتوى بعد الدمج:</p>
        {view.merged.map((m) => <Row key={m.key} k={m.key} v={m.value} />)}
      </div>
      <div className="space-y-1 rounded-md border bg-destructive/5 p-3">
        <Badge variant="destructive">ستُؤرشف ({view.mergeIds.length})</Badge>
        {view.mergeIds.map((id) => <p key={id} className="font-mono text-xs" dir="ltr">{id}</p>)}
      </div>
    </div>
  );
  return (
    <div className="space-y-1 rounded-md border bg-muted/40 p-3">
      <Badge variant="outline">{view.mode === "create" ? "إنشاء خانة جديدة" : "إعادة تسمية خانة"}</Badge>
      <Row k="اسم الخانة" v={view.field_name} /><Row k="النطاق" v={view.scope} /><Row k="المفتاح" v={view.field_key} />
      {view.data_type ? <Row k="نوع القيمة" v={view.data_type} /> : null}{view.description ? <Row k="الوصف" v={view.description} /> : null}
    </div>
  );
}

function Versions() {
  const s = useScope();
  const qc = useQueryClient();
  const q = useQuery(knowledgeVersionsQuery(s));
  const rollback = useServerFn(rollbackKnowledgeVersion);
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data?.length) return <EmptyState title="لا توجد نسخ بعد" />;
  return (
    <div className="space-y-2">
      {q.data.map((v) => (
        <Card key={v.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
          <div><b>نسخة {v.version_number}</b> — {v.diff_summary || "بدون وصف"} <span className="text-xs text-muted-foreground">({new Date(v.created_at).toLocaleString("ar-EG")})</span></div>
          <Confirm trigger={<Button size="sm" variant="outline">تراجع</Button>} title="التراجع إلى هذه النسخة؟" description="سيتم إنشاء نسخة جديدة تعيد البيانات كما كانت." onConfirm={async () => {
            try { await rollback({ data: { workspaceId: s.workspaceId, versionId: v.id } }); toast.success("تم التراجع"); } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر التراجع"); }
            await qc.invalidateQueries({ queryKey: ["knowledge-versions"] });
          }} />
        </Card>
      ))}
    </div>
  );
}
