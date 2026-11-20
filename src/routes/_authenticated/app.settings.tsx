// ============= Full file contents =============
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { accountQuery, useCreateWorkspace } from "@/lib/account";
import { membersQuery, settingsQuery, useSaveDisplayName, useSaveSettings } from "@/lib/operations";
import { BusinessKindPicker } from "@/components/app/business-kind-picker";
import { AccordionBox } from "@/components/app/accordion-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, PageHeader, Field } from "@/components/app/states";
import { IntegrationSections } from "@/components/app/integrations-panel";
import { PixelSettings } from "@/components/app/pixel-settings";

export const Route = createFileRoute("/_authenticated/app/settings")({
  head: () => ({
    meta: [
      { title: "الإعدادات — Modrator" },
      { name: "description", content: "إعدادات الحساب والرد الآلي والقنوات والصلاحيات" },
      { property: "og:title", content: "الإعدادات — Modrator" },
      { property: "og:description", content: "إعدادات الحساب والرد الآلي والقنوات والصلاحيات" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Settings,
});

const ROLE: Record<string, string> = { owner: "مالك", admin: "مدير", member: "عضو" };

function NewWorkspaceBox() {
  const create = useCreateWorkspace();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"services" | "ecommerce" | "">("");
  return (
    <AccordionBox title="إنشاء حساب جديد بنفس المستخدم">
      <p className="text-sm text-muted-foreground">حساب عمل منفصل ببياناته وقنواته، تدخل إليه بنفس البريد وتتنقل بينه وبين حساباتك من القائمة.</p>
      <form className="space-y-3" onSubmit={(e) => {
        e.preventDefault();
        if (!kind) { toast.error("اختر طبيعة النشاط"); return; }
        create.mutate({ name: name.trim(), system: kind }, {
          onSuccess: () => { toast.success("تم إنشاء الحساب والانتقال إليه"); setName(""); setKind(""); },
          onError: (er) => toast.error(`تعذر الإنشاء: ${er.message}`),
        });
      }}>
        <Input required placeholder="اسم النشاط" value={name} onChange={(e) => setName(e.target.value)} />
        <BusinessKindPicker value={kind} onChange={setKind} />
        <Button size="sm" type="submit" disabled={create.isPending || !name.trim() || !kind}>إنشاء الحساب</Button>
      </form>
    </AccordionBox>
  );
}

function Settings() {
  const s = useScope();
  const account = useQuery(accountQuery);
  const settings = useQuery(settingsQuery(s));
  const members = useQuery(membersQuery(s));
  const saveName = useSaveDisplayName(s.userId);
  const save = useSaveSettings(s);
  const [name, setName] = useState("");
  const [v, setV] = useState({ ai_tone: "", ai_language: "", ai_instructions: "", auto_reply_enabled: false, handoff_rules: "" });
  useEffect(() => { setName(account.data?.displayName ?? ""); }, [account.data?.displayName]);
  useEffect(() => {
    const d = settings.data;
    setV({
      ai_tone: d?.ai_tone ?? "friendly", ai_language: d?.ai_language ?? "ar", ai_instructions: d?.ai_instructions ?? "",
      auto_reply_enabled: d?.auto_reply_enabled ?? false, handoff_rules: d?.handoff_rules ?? "",
    });
  }, [settings.data]);
  const canEdit = s.role === "owner" || s.role === "admin";
  const err = (e: Error) => toast.error(`فشل الحفظ: ${e.message}`);
  const saveSys = () => save.mutate({ ...v, ai_instructions: v.ai_instructions || null, handoff_rules: v.handoff_rules || null },
    { onSuccess: () => toast.success("تم حفظ إعدادات النظام"), onError: err });

  return (
    <div className="space-y-4">
      <PageHeader title="الإعدادات" />
      <AccordionBox title="الحساب والملف الشخصي">
        <p className="text-sm text-muted-foreground" dir="ltr">{account.data?.email}</p>
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); saveName.mutate(name.trim(), { onSuccess: () => toast.success("تم حفظ الاسم"), onError: err }); }}>
          <Input placeholder="الاسم المعروض" value={name} onChange={(e) => setName(e.target.value)} />
          <Button size="sm" type="submit" disabled={saveName.isPending}>حفظ</Button>
        </form>
      </AccordionBox>

      {settings.isLoading ? <LoadingState rows={2} /> : settings.error ? <ErrorState error={settings.error} onRetry={() => settings.refetch()} /> : (
        <>
          {!canEdit && <p className="text-sm text-muted-foreground">تعديل الإعدادات متاح للمالك والمدير فقط.</p>}
          <AccordionBox title="أسلوب الرد ونبرته">
            <p className="text-sm text-muted-foreground">اكتب تعليماتك بحرية للأسلوب والنبرة واللهجة والصياغة. تتحكم في طريقة الكتابة فقط، ويسري على كل محادثات هذا الحساب. لا يضيف معلومات ولا يغيّر الأسعار أو البيانات.</p>
            <Field label="تعليمات الرد (System Prompt)"><Textarea rows={10} disabled={!canEdit} placeholder={"اكتب بحرية كيف تريد أن يرد النظام، مثال:\n- الأسلوب: ودود ومختصر\n- اللهجة: مصرية\n- نادِ العميل بـ«حضرتك»\n- لا تزيد عن سطرين"} value={v.ai_instructions} onChange={(e) => setV({ ...v, ai_instructions: e.target.value })} /></Field>
            {canEdit && <Button size="sm" onClick={saveSys} disabled={save.isPending}>حفظ</Button>}
          </AccordionBox>
          <AccordionBox title="الرد الآلي والتدخل اليدوي">
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>تفعيل الرد الآلي (الردود عالية الثقة تُعتمد آليًا؛ غيرها يحتاج مراجعة)</span>
              <Switch disabled={!canEdit} checked={v.auto_reply_enabled} onCheckedChange={(x) => setV({ ...v, auto_reply_enabled: x })} />
            </label>
            <Field label="قواعد التحويل للتدخل البشري"><Textarea disabled={!canEdit} value={v.handoff_rules} onChange={(e) => setV({ ...v, handoff_rules: e.target.value })} /></Field>
            {canEdit && <Button size="sm" onClick={saveSys} disabled={save.isPending}>حفظ</Button>}
          </AccordionBox>
        </>
      )}

      <IntegrationSections />

      <PixelSettings />

      <NewWorkspaceBox />

      <AccordionBox title="الأمان والصلاحيات">
        <p className="text-sm">دورك في مساحة العمل: <strong>{ROLE[s.role] ?? s.role}</strong></p>
        {members.isLoading ? <LoadingState rows={1} /> : members.error ? <ErrorState error={members.error} /> : (
          <div className="space-y-1">
            {members.data?.map((m) => (
              <div key={m.id} className="flex justify-between text-sm">
                <span>{m.user_id === s.userId ? "أنت" : "عضو"}</span>
                <span className="text-muted-foreground">{ROLE[m.role]} · {m.status === "active" ? "نشط" : "مؤرشف"}</span>
              </div>
            ))}
          </div>
        )}
      </AccordionBox>
    </div>
  );
}
