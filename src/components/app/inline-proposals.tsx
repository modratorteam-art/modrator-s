// A proposal shown inside the assistant's chat message: what will change + one-tap approve.
// Not approving and writing again lets the assistant revise it (the server marks the old one not accepted).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { proposalsByIdsQuery, type KProposal } from "@/lib/knowledge-review";
import { approveKnowledgeProposal } from "@/lib/knowledge.functions";
import { KNOWLEDGE_TYPES, type KnowledgeType } from "@/core/knowledge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const ACTION: Record<string, string> = { create: "إضافة", update: "تعديل", deprecate: "إيقاف", merge: "دمج", split: "تقسيم", schema_change: "خانة بيانات" };
const STATUS: Record<string, string> = { approved: "تم الاعتماد ✓", rejected: "لم يُعتمد", conflict: "تعارض — راجعه من «تحتاج اعتماد»" };
const show = (v: unknown) => (v == null ? "" : typeof v === "string" ? v : typeof v === "boolean" ? (v ? "نعم" : "لا") : JSON.stringify(v));

export function InlineProposals({ ids }: { ids: string[] }) {
  const s = useScope();
  const q = useQuery(proposalsByIdsQuery(s, ids));
  if (!q.data?.length) return null;
  return <div className="mt-3 flex flex-col gap-2 whitespace-normal">{q.data.map((p) => <One key={p.id} p={p} />)}</div>;
}

function One({ p }: { p: KProposal }) {
  const s = useScope();
  const qc = useQueryClient();
  const approve = useServerFn(approveKnowledgeProposal);
  const [busy, setBusy] = useState(false);
  const type = KNOWLEDGE_TYPES[p.target_source_type as KnowledgeType];
  const fields = Object.entries(p.proposed_payload ?? {}).filter(([k, v]) => k !== "status" && show(v).trim());
  const open = p.status === "pending_approval" || p.status === "draft";
  const go = async () => {
    setBusy(true);
    try {
      const r = await approve({ data: { workspaceId: s.workspaceId, proposalId: p.id } });
      if (r.status === "conflict") toast.error("البيانات اتغيرت من وقت المقترح، راجعه من «تحتاج اعتماد»");
      else toast.success("تم الاعتماد");
      await qc.invalidateQueries({ queryKey: ["knowledge-proposals"] });
    } catch (e) { toast.error(e instanceof Error ? e.message : "تعذر الاعتماد"); }
    finally { setBusy(false); }
  };
  return (
    <div className="rounded-xl border bg-muted/50 p-3 text-sm">
      <p className="mb-2 font-semibold">{ACTION[p.action_type] ?? p.action_type} {type?.name ?? p.target_source_type}</p>
      <dl className="flex flex-col gap-1.5">
        {fields.map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-muted-foreground">{type?.fields[k] ?? k}</dt>
            <dd className="whitespace-pre-wrap break-words">{show(v)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3">
        {open
          ? <Button size="sm" onClick={go} disabled={busy}>{busy ? "جارٍ الاعتماد…" : "اعتماد ✓"}</Button>
          : <Badge variant={p.status === "approved" ? "default" : "secondary"}>{STATUS[p.status] ?? p.status}</Badge>}
        {open ? <p className="mt-2 text-xs text-muted-foreground">مش عاجبك؟ اكتب للمساعد تعدّل إيه.</p> : null}
      </div>
    </div>
  );
}
