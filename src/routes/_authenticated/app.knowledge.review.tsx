import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { knowledgeProposalsQuery, knowledgeVersionsQuery, diffFields, type KProposal } from "@/lib/knowledge-review";
import { approveKnowledgeProposal, rejectKnowledgeProposal, rollbackKnowledgeVersion } from "@/lib/knowledge.functions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader, LoadingState, ErrorState, EmptyState, Confirm } from "@/components/app/states";

const T = "مركز مراجعة المعرفة — Modrator";
const D = "راجع مقترحات المعرفة: اعتمد أو عدّل أو ارفض، وتراجع عن أي نسخة سابقة.";
export const Route = createFileRoute("/_authenticated/app/knowledge/review")({
  head: () => ({ meta: [{ title: T }, { name: "description", content: D }, { property: "og:title", content: T }, { property: "og:description", content: D }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: ReviewPage,
});

const ACTION: Record<string, string> = { create: "إضافة", update: "تعديل", merge: "دمج", split: "تقسيم", deprecate: "إيقاف", schema_change: "تغيير حقول" };
const NATURE: Record<string, string> = { confirmed: "مؤكد", system: "من النظام", inferred: "استنتاج", incomplete: "ناقص" };

function ReviewPage() {
  const s = useScope();
  const [tab, setTab] = useState<"open" | "done" | "versions">("open");
  return (
    <div className="space-y-4">
      <PageHeader title="مركز مراجعة المعرفة" subtitle={D} />
      <div className="flex flex-wrap gap-2">
        <Button variant={tab === "open" ? "default" : "outline"} onClick={() => setTab("open")}>بانتظار الاعتماد</Button>
        <Button variant={tab === "done" ? "default" : "outline"} onClick={() => setTab("done")}>تم التعامل معها</Button>
        <Button variant={tab === "versions" ? "default" : "outline"} onClick={() => setTab("versions")}>سجل النسخ</Button>
        <Button variant="ghost" asChild><Link to="/app/knowledge/assistant">مساعد تطوير المعرفة</Link></Button>
      </div>
      {tab === "versions" ? <Versions /> : <Proposals open={tab === "open"} key={tab + s.workspaceId} />}
    </div>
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
      <div className="space-y-2">
        {diff.map((d) => (
          <div key={d.key} className="grid gap-2 rounded-md border p-2 text-sm md:grid-cols-[120px_1fr_1fr]">
            <b>{d.key}</b>
            <p className="whitespace-pre-wrap bg-destructive/10 p-1 line-through">{d.before || "—"}</p>
            <p className="whitespace-pre-wrap bg-primary/10 p-1">{d.after || "—"}</p>
          </div>
        ))}
      </div>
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
