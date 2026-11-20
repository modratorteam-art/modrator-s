import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { useArchiveCode, useRevokeSupport, useSaveCode, useSupportCodes } from "@/lib/billing";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Confirm, ErrorState, Field, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/admin/support-codes")({
  head: () => ({ meta: [{ title: "أكواد دعم Rady Ads — إدارة Modrator" }, { name: "description", content: "إنشاء وإدارة أكواد دعم Rady Ads والمستفيدين" }, { property: "og:title", content: "أكواد دعم Rady Ads — إدارة Modrator" }, { property: "og:description", content: "إنشاء وإدارة أكواد دعم Rady Ads والمستفيدين" }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Codes,
});

const USE_STATUS: Record<string, string> = { active: "سارٍ", replaced: "استُبدل بكود أحدث", revoked: "أُلغي إداريًا" };

function NewCode() {
  const save = useSaveCode();
  const [v, setV] = useState({ code: "", percent: "25", max: "", expires: "", note: "" });
  return (
    <Card className="space-y-2 p-4 shadow-sm">
      <p className="font-semibold">كود جديد</p>
      <div className="grid gap-2 md:grid-cols-3">
        <Field label="الكود (اتركه فارغًا لإنشاء عشوائي)"><Input dir="ltr" value={v.code} onChange={(e) => setV({ ...v, code: e.target.value.toUpperCase() })} /></Field>
        <Field label="نسبة الدعم %"><Input type="number" dir="ltr" value={v.percent} onChange={(e) => setV({ ...v, percent: e.target.value })} /></Field>
        <Field label="أقصى عدد تفعيلات (فارغ = بلا حد)"><Input type="number" dir="ltr" value={v.max} onChange={(e) => setV({ ...v, max: e.target.value })} /></Field>
        <Field label="تاريخ الانتهاء"><Input type="datetime-local" dir="ltr" value={v.expires} onChange={(e) => setV({ ...v, expires: e.target.value })} /></Field>
        <Field label="ملاحظة داخلية"><Input value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
      </div>
      <Button disabled={save.isPending} onClick={() => save.mutate({
        code: v.code.trim() || undefined, support_percent: Number(v.percent), max_uses: v.max ? Number(v.max) : null,
        expires_at: v.expires ? new Date(v.expires).toISOString() : null, note: v.note || null, is_active: true,
      }, { onSuccess: (r) => { toast.success(`تم إنشاء الكود ${"code" in r ? r.code : ""}`); setV({ code: "", percent: v.percent, max: "", expires: "", note: "" }); }, onError: (e) => toast.error(e.message) })}>إنشاء الكود</Button>
    </Card>
  );
}

function Codes() {
  const q = useSupportCodes();
  const save = useSaveCode();
  const archive = useArchiveCode();
  const revoke = useRevokeSupport();
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const { codes, uses } = q.data;
  return (
    <div className="space-y-3">
      <PageHeader title="أكواد دعم Rady Ads" subtitle="الإيقاف أو الأرشفة يمنع التفعيلات الجديدة ولا يلغي دعم المستفيدين السابقين" />
      <NewCode />
      {codes.filter((c) => !c.archived).map((c) => {
        const ben = uses.filter((u) => u.code_id === c.id);
        return (
          <Card key={c.id} className="space-y-2 p-3 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono font-bold" dir="ltr">{c.code}</span>
              <Badge variant="secondary">{Number(c.support_percent)}%</Badge>
              <Badge variant="outline">{c.times_used}{c.max_uses ? ` / ${c.max_uses}` : ""} تفعيل</Badge>
              {c.expires_at && <Badge variant={new Date(c.expires_at) < new Date() ? "destructive" : "outline"}>ينتهي {fmtDate(c.expires_at)}</Badge>}
              <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(c.code).then(() => toast.success("تم النسخ"))}>نسخ</Button>
              <label className="ms-auto flex items-center gap-1 text-xs"><Switch checked={c.is_active} onCheckedChange={(x) => save.mutate({ id: c.id, support_percent: Number(c.support_percent), max_uses: c.max_uses, expires_at: c.expires_at ? new Date(c.expires_at).toISOString() : null, note: c.note, is_active: x }, { onError: (e) => toast.error(e.message) })} /> نشط</label>
              <Confirm trigger={<Button size="sm" variant="ghost">أرشفة</Button>} title="أرشفة الكود؟" description="لن يمكن تفعيله مجددًا، ويبقى دعم المستفيدين الحاليين." onConfirm={() => archive.mutate(c.id, { onSuccess: () => toast.success("تمت الأرشفة") })} />
            </div>
            {c.note && <p className="text-xs text-muted-foreground">{c.note}</p>}
            {!!ben.length && (
              <details className="text-xs"><summary className="cursor-pointer">المستفيدون ({ben.length})</summary>
                {ben.map((u) => (
                  <div key={u.id} className="flex flex-wrap items-center gap-2 border-b py-1">
                    <span>{u.workspace_name}</span><span>{Number(u.support_percent)}%</span><span>{fmtDate(u.activated_at)}</span><Badge variant="outline">{USE_STATUS[u.status]}</Badge>
                    {u.status === "active" && <Confirm trigger={<Button size="sm" variant="ghost">إلغاء الدعم</Button>} title="إلغاء دعم هذا الحساب؟" description="تصبح نسبة الدعم صفرًا للعمليات اللاحقة فقط."
                      onConfirm={() => revoke.mutate({ workspaceId: u.workspace_id, reason: `إلغاء إداري لكود ${c.code}` }, { onSuccess: () => toast.success("تم الإلغاء"), onError: (e) => toast.error(e.message) })} />}
                  </div>
                ))}
              </details>
            )}
          </Card>
        );
      })}
    </div>
  );
}
