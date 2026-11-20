import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { SYSTEMS } from "@/lib/systems";
import { generalKnowledgeQuery, useSaveGeneralKnowledge, useToggleGeneralKnowledge, type GeneralKnowledge, type KnowledgeKind } from "@/lib/knowledge";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, Field } from "@/components/app/states";

const KIND: Record<KnowledgeKind, string> = { policy: "سياسة", faq: "سؤال شائع", rule: "قاعدة" };
const empty = { kind: "policy" as KnowledgeKind, title: "", body: "", keywords: "" };

export function GeneralKnowledgeSection() {
  const s = useScope();
  const q = useQuery(generalKnowledgeQuery(s));
  const save = useSaveGeneralKnowledge(s);
  const toggle = useToggleGeneralKnowledge(s);
  const canEdit = s.role === "owner" || s.role === "admin";
  const [edit, setEdit] = useState<{ id?: string } & typeof empty>(empty);
  const err = (e: Error) => toast.error(`فشل الحفظ: ${e.message}`);

  const submit = () => {
    if (!edit.title.trim() || !edit.body.trim()) { toast.error("العنوان والنص مطلوبان"); return; }
    save.mutate(
      { ...(edit.id ? { id: edit.id } : {}), kind: edit.kind, title: edit.title.trim(), body: edit.body.trim(), keywords: edit.keywords.split(/[,،]/).map((k) => k.trim()).filter(Boolean) },
      { onSuccess: () => { toast.success("تم الحفظ"); setEdit(empty); }, onError: err },
    );
  };
  const startEdit = (k: GeneralKnowledge) => setEdit({ id: k.id, kind: k.kind, title: k.title, body: k.body, keywords: k.keywords.join("، ") });

  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <h2 className="font-semibold">المعلومات العامة</h2>
      <p className="text-sm text-muted-foreground">
        سياسات وأسئلة شائعة تخص هذا النظام فقط. تُستخدم في الردود عندما لا تكون المحادثة مرتبطة بـ{SYSTEMS[s.system].terms.item}، وتُضاف مع معلوماته إذا كانت عامة أو تطابقت كلماتها المفتاحية. عند التعارض تُقدَّم معلومات {SYSTEMS[s.system].terms.item} نفسها.
      </p>
      {q.isLoading ? <LoadingState rows={2} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <div className="space-y-2">
          {!q.data?.length && <p className="text-sm text-muted-foreground">لا توجد معلومات عامة بعد.</p>}
          {q.data?.map((k) => (
            <div key={k.id} className={`rounded-md border p-3 text-sm ${k.active ? "" : "opacity-60"}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2"><Badge variant="secondary">{KIND[k.kind]}</Badge><strong>{k.title}</strong>{!k.active && <Badge variant="outline">موقوفة</Badge>}</div>
                {canEdit && (
                  <div className="flex items-center gap-2">
                    <Switch aria-label="تفعيل" checked={k.active} disabled={toggle.isPending} onCheckedChange={(a) => toggle.mutate({ id: k.id, active: a }, { onError: err })} />
                    <Button size="sm" variant="ghost" onClick={() => startEdit(k)}>تعديل</Button>
                  </div>
                )}
              </div>
              <p className="mt-1 whitespace-pre-wrap text-muted-foreground">{k.body}</p>
              {k.keywords.length > 0 && <p className="mt-1 text-xs text-muted-foreground">كلمات مفتاحية: {k.keywords.join("، ")}</p>}
            </div>
          ))}
        </div>
      )}
      {canEdit ? (
        <div className="space-y-2 border-t pt-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="النوع">
              <select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={edit.kind} onChange={(e) => setEdit({ ...edit, kind: e.target.value as KnowledgeKind })}>
                {Object.entries(KIND).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </Field>
            <Field label="العنوان"><Input value={edit.title} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></Field>
          </div>
          <Field label="النص المعتمد"><Textarea value={edit.body} onChange={(e) => setEdit({ ...edit, body: e.target.value })} /></Field>
          <Field label="كلمات مفتاحية (اختياري، مفصولة بفواصل — فارغة = تنطبق على الكل)"><Input value={edit.keywords} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} /></Field>
          <div className="flex gap-2">
            <Button size="sm" onClick={submit} disabled={save.isPending}>{edit.id ? "حفظ التعديل" : "إضافة"}</Button>
            {edit.id && <Button size="sm" variant="ghost" onClick={() => setEdit(empty)}>إلغاء</Button>}
          </div>
        </div>
      ) : <p className="text-sm text-muted-foreground">الإضافة والتعديل متاحان للمالك والمدير فقط.</p>}
    </Card>
  );
}
