import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useOpenAiSettings, useSaveOpenAiKey, useSaveOpenAiModels, useSetOpenAiKeyEnabled, useTestOpenAiKey } from "@/lib/openai-admin";
import { KEY_LABEL, TEST_LABEL, type KeyKind, type KeyTestStatus } from "@/core/billing/openai-keys";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ErrorState, Field, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/admin/openai")({
  head: () => ({
    meta: [
      { title: "إعدادات OpenAI — إدارة Modrator" },
      { name: "description", content: "إدارة مفتاحي OpenAI لمراقبة التكلفة وتشغيل النماذج واختبار الاتصال" },
      { property: "og:title", content: "إعدادات OpenAI — إدارة Modrator" },
      { property: "og:description", content: "إدارة مفتاحي OpenAI لمراقبة التكلفة وتشغيل النماذج واختبار الاتصال" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: OpenAiSettings,
});

const PURPOSE: Record<KeyKind, string> = {
  admin: "يجلب التكلفة الفعلية والاستهلاك من حساب مؤسسة OpenAI (/v1/organization/costs و /v1/organization/usage/completions). يجب أن يكون Admin key.",
  usage: "ينفّذ كل عمليات الذكاء الاصطناعي لمستخدمي المنصة: تحليل النية، كتابة الردود، الأسئلة التكميلية، الصور، مراجعة الإرشادات، تفريغ الصوت.",
};

function OpenAiSettings() {
  const q = useOpenAiSettings();
  const models = useSaveOpenAiModels();
  const [m, setM] = useState({ chat: "", transcribe: "" });
  useEffect(() => { if (q.data) setM({ chat: q.data.models.openai_chat_model ?? "", transcribe: q.data.models.openai_transcribe_model ?? "" }); }, [q.data]);
  if (q.isLoading) return <LoadingState />;
  if (q.error || !q.data) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return (
    <div className="space-y-4">
      <PageHeader title="إعدادات OpenAI" />
      {!q.data.encReady && <Card className="p-4 text-sm text-destructive">مفتاح التشفير على الخادم غير مضبوط؛ لا يمكن حفظ المفاتيح.</Card>}
      {(["admin", "usage"] as const).map((k) => <KeyCard key={k} kind={k} row={q.data.keys.find((r) => r.kind === k) ?? null} />)}
      <Card className="space-y-3 p-4 shadow-sm">
        <p className="font-semibold">نماذج التشغيل</p>
        <p className="text-xs text-muted-foreground">تُستخدم مع مفتاح التشغيل. إذا لم يُحفظ مفتاح التشغيل أو نموذج المحادثة، يستمر النظام على المزوّد السابق حتى تكتمل الإعدادات.</p>
        <div className="grid gap-2 md:grid-cols-2">
          <Field label="نموذج المحادثة والصور (مثال: gpt-4o-mini)"><Input dir="ltr" value={m.chat} onChange={(e) => setM({ ...m, chat: e.target.value })} /></Field>
          <Field label="نموذج تفريغ الصوت (يُحاسب بالتوكنز، مثال: gpt-4o-mini-transcribe)"><Input dir="ltr" value={m.transcribe} onChange={(e) => setM({ ...m, transcribe: e.target.value })} /></Field>
        </div>
        <Button disabled={models.isPending} onClick={() => models.mutate(m, { onSuccess: () => toast.success("تم حفظ النماذج"), onError: (e) => toast.error(e.message) })}>حفظ النماذج</Button>
      </Card>
    </div>
  );
}

function KeyCard({ kind, row }: { kind: KeyKind; row: { last4: string; enabled: boolean; updated_at: string; last_test_at: string | null; last_test_status: string | null; last_test_message: string | null } | null }) {
  const save = useSaveOpenAiKey(), test = useTestOpenAiKey(), en = useSetOpenAiKeyEnabled();
  const [key, setKey] = useState("");
  const show = (r: { status: KeyTestStatus; message: string }) => (r.status === "ok" ? toast.success : toast.error)(`${TEST_LABEL[r.status]}: ${r.message}`);
  const st = row?.last_test_status as KeyTestStatus | null;
  return (
    <Card className="space-y-3 p-4 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-semibold" dir="ltr">{KEY_LABEL[kind]}</p>
        <Badge variant={row ? (row.enabled ? "default" : "secondary") : "outline"}>{row ? (row.enabled ? "محفوظ ومفعّل" : "محفوظ ومعطّل") : "غير محفوظ"}</Badge>
        {st && <Badge variant={st === "ok" ? "default" : "destructive"}>{TEST_LABEL[st]}</Badge>}
      </div>
      <p className="text-xs text-muted-foreground">{PURPOSE[kind]}</p>
      {row && (
        <div className="space-y-1 text-xs text-muted-foreground">
          <p dir="ltr">sk-…{row.last4} · حُفظ {fmtDate(row.updated_at)}</p>
          <p>آخر اختبار: {row.last_test_at ? `${fmtDate(row.last_test_at)} — ${row.last_test_message ?? ""}` : "لم يُختبر"}</p>
          <label className="flex items-center gap-2"><Switch checked={row.enabled} disabled={en.isPending} onCheckedChange={(v) => en.mutate({ kind, enabled: v }, { onError: (e) => toast.error(e.message) })} /> مفعّل</label>
        </div>
      )}
      <form className="flex flex-col gap-2 md:flex-row" onSubmit={(e) => {
        e.preventDefault();
        save.mutate({ kind, key }, { onSuccess: (r) => { setKey(""); show(r); }, onError: (er) => toast.error(er.message) });
      }}>
        <Input type="password" autoComplete="off" dir="ltr" placeholder={kind === "admin" ? "sk-admin-..." : "sk-..."} value={key} onChange={(e) => setKey(e.target.value)} aria-label={`مفتاح ${KEY_LABEL[kind]}`} />
        <Button type="submit" disabled={save.isPending || key.trim().length < 20}>{row ? "استبدال المفتاح" : "حفظ المفتاح"}</Button>
        {row && <Button type="button" variant="outline" disabled={test.isPending} onClick={() => test.mutate({ kind }, { onSuccess: show, onError: (er) => toast.error(er.message) })}>اختبار الاتصال</Button>}
      </form>
    </Card>
  );
}
