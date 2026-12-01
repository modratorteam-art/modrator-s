// ============= Full file contents =============
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { accountQuery, useCreateWorkspace } from "@/lib/account";
import { membersQuery, useSaveDisplayName } from "@/lib/operations";
import { BusinessKindPicker } from "@/components/app/business-kind-picker";
import { AccordionBox } from "@/components/app/accordion-box";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { LoadingState, ErrorState, PageHeader, Field } from "@/components/app/states";
import { IntegrationSections } from "@/components/app/integrations-panel";
import { ResponseTone } from "@/components/app/response-tone";
import { PixelSettings } from "@/components/app/pixel-settings";

export const Route = createFileRoute("/_authenticated/app/settings")({
  head: () => ({
    meta: [
      { title: "الإعدادات — Modrator" },
      { name: "description", content: "إعدادات الحساب والقنوات والصلاحيات" },
      { property: "og:title", content: "الإعدادات — Modrator" },
      { property: "og:description", content: "إعدادات الحساب والقنوات والصلاحيات" },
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
  const members = useQuery(membersQuery(s));
  const saveName = useSaveDisplayName(s.userId);
  const [name, setName] = useState("");
  useEffect(() => { setName(account.data?.displayName ?? ""); }, [account.data?.displayName]);
  const canEdit = s.role === "owner" || s.role === "admin";
  const err = (e: Error) => toast.error(`فشل الحفظ: ${e.message}`);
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

      <IntegrationSections />

      <PixelSettings />

      <ResponseTone />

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
