import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { flowsQuery, useSaveFlow, type Flow } from "@/lib/operations";
import { catalogListQuery } from "@/lib/catalog";
import { useRunTimeouts } from "@/lib/engine";
import { SYSTEMS } from "@/lib/systems";
import { FLOW_STATUS, fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { LoadingState, ErrorState, EmptyState, PageHeader, Field } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/flows/")({
  head: () => ({
    meta: [
      { title: "المسارات — Modrator" },
      { name: "description", content: "مسارات المحادثة لكل نظام" },
      { property: "og:title", content: "المسارات — Modrator" },
      { property: "og:description", content: "مسارات المحادثة لكل نظام" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Flows,
});

function Flows() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(flowsQuery(s));
  const items = useQuery(catalogListQuery(s));
  const name = (id: string | null) => items.data?.find((i) => i.id === id)?.name;
  const add = <Button asChild size="sm" variant="outline"><Link to="/app/guidance">بطاقات التوجيه</Link></Button>;
    const tick = useRunTimeouts(s);
  const [q, setQ] = useState("");
  const [st, setSt] = useState("all");
  const list = (data ?? []).filter((f) => !f.managed && (st === "all" || f.status === st) && (!q || f.name.includes(q) || (f.description ?? "").includes(q)));
  return (
    <>
      <PageHeader title="المسارات القديمة" subtitle={`للقراءة فقط. نقلها لبطاقات التوجيه من صفحة البطاقات.`} action={add} />
      <div className="mb-3 flex flex-wrap gap-2">
        <Input className="min-w-0 flex-1" placeholder="بحث في المسارات" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="h-9 rounded-md border bg-background px-2 text-sm" value={st} onChange={(e) => setSt(e.target.value)}>
          <option value="all">كل الحالات</option>
          {Object.entries(FLOW_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <Button size="sm" variant="outline" disabled={tick.isPending} onClick={() => tick.mutate(undefined, {
          onSuccess: (r) => toast.success(`فُحص ${r.checked} تشغيل منتظر · مستحق ${r.due} · نُفذ ${r.fired}${r.errors.length ? ` · أخطاء ${r.errors.length}` : ""}`),
          onError: (e) => toast.error(e.message) })}>فحص مهلات الانتظار</Button>
      </div>
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : !data?.length ? (
        <EmptyState title="لا توجد مسارات" hint="أنشئ مسارًا ثم افتح المحرر لإضافة الخطوات أو تحميل قالب أولي." action={add} />
      ) : (
        <div className="space-y-2">
          {list.length === 0 && <p className="text-sm text-muted-foreground">لا نتائج مطابقة.</p>}
          {list.map((f) => (
            <Card key={f.id} className="flex items-center justify-between gap-3 p-4 shadow-sm">
              <div className="min-w-0">
                <p className="truncate font-semibold">{f.name}</p>
                <p className="truncate text-sm text-muted-foreground">{f.description ?? "—"}</p>
                <p className="text-xs text-muted-foreground">{f.item_id ? `مرتبط بـ: ${name(f.item_id) ?? "…"}` : "عام لكل العناصر"} · {fmtDate(f.updated_at)}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-2">
                <Badge variant={f.status === "active" ? "default" : "secondary"}>{FLOW_STATUS[f.status]}</Badge>
                <div className="flex gap-1">
                  <Button asChild size="sm" variant="outline"><Link to="/app/flows/$id" params={{ id: f.id }}>عرض</Link></Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}

function FlowDialog({ trigger, flow }: { trigger: ReactNode; flow?: Flow }) {
  const s = useScope();
  const save = useSaveFlow(s);
  const items = useQuery(catalogListQuery(s));
  const [open, setOpen] = useState(false);
  const init = () => ({ name: flow?.name ?? "", description: flow?.description ?? "", item_id: flow?.item_id ?? "none", archived: flow?.status === "archived" });
  const [v, setV] = useState(init);
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (o) setV(init()); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent dir="rtl">
        <DialogHeader><DialogTitle>{flow ? "بيانات المسار" : "مسار جديد"}</DialogTitle></DialogHeader>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          const input = {
            name: v.name.trim(), description: v.description || null, item_id: v.item_id === "none" ? null : v.item_id,
            ...(flow && v.archived !== (flow.status === "archived") ? { status: (v.archived ? "archived" : "draft") as Flow["status"] } : {}),
          };
          save.mutate({ ...(flow ? { id: flow.id } : {}), input }, {
            onSuccess: () => { toast.success("تم الحفظ"); setOpen(false); },
            onError: (er) => toast.error(`فشل الحفظ: ${er.message}`),
          });
        }}>
          <Field label="الاسم"><Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field>
          <Field label="الوصف"><Textarea value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></Field>
          <Field label={`ربط بـ${SYSTEMS[s.system].terms.item} (من هذا النظام فقط)`}>
            <Select value={v.item_id} onValueChange={(x) => setV({ ...v, item_id: x })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">عام</SelectItem>
                {(items.data ?? []).filter((i) => i.status !== "archived").map((i) => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          {flow && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={v.archived} onChange={(e) => setV({ ...v, archived: e.target.checked })} /> أرشفة المسار
            </label>
          )}
          <p className="text-xs text-muted-foreground">التفعيل يتم من المحرر بعد التحقق من سلامة المسار.</p>
          <Button type="submit" className="w-full" disabled={save.isPending || !v.name.trim()}>حفظ</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
