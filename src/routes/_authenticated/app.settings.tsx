import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, Upload } from "lucide-react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import {
  accountQuery,
  useChangePassword,
  useCreateWorkspace,
  useUploadAvatar,
} from "@/lib/account";
import { membersQuery, useSaveDisplayName } from "@/lib/operations";
import { BusinessKindPicker } from "@/components/app/business-kind-picker";
import { AccordionBox } from "@/components/app/accordion-box";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingState, ErrorState, PageHeader } from "@/components/app/states";
import { IntegrationSections } from "@/components/app/integrations-panel";
import { PixelSettings } from "@/components/app/pixel-settings";
import { InvoiceSettingsPanel } from "@/components/app/invoice-settings-panel";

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
      <p className="text-sm text-muted-foreground">
        حساب عمل منفصل ببياناته وقنواته، تدخل إليه بنفس البريد وتتنقل بينه وبين حساباتك من القائمة.
      </p>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!kind) {
            toast.error("اختر طبيعة النشاط");
            return;
          }
          create.mutate(
            { name: name.trim(), system: kind },
            {
              onSuccess: () => {
                toast.success("تم إنشاء الحساب والانتقال إليه");
                setName("");
                setKind("");
              },
              onError: (er) => toast.error(`تعذر الإنشاء: ${er.message}`),
            },
          );
        }}
      >
        <Input
          required
          placeholder="اسم النشاط"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <BusinessKindPicker value={kind} onChange={setKind} />
        <Button size="sm" type="submit" disabled={create.isPending || !name.trim() || !kind}>
          إنشاء الحساب
        </Button>
      </form>
    </AccordionBox>
  );
}

function PasswordBox() {
  const changePassword = useChangePassword();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (password !== confirmation) {
      toast.error("تأكيد كلمة السر غير مطابق");
      return;
    }
    changePassword.mutate(password, {
      onSuccess: () => {
        toast.success("تم تغيير كلمة السر");
        setPassword("");
        setConfirmation("");
      },
      onError: (er) => toast.error(`تعذر تغيير كلمة السر: ${er.message}`),
    });
  };
  return (
    <div className="space-y-3 border-t pt-3">
      <div className="flex items-center gap-2 text-sm font-semibold">
        <KeyRound className="size-4" /> تغيير كلمة السر
      </div>
      <form className="grid gap-3 sm:grid-cols-2" onSubmit={submit}>
        <Input
          aria-label="كلمة السر الجديدة"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={6}
          required
          placeholder="كلمة السر الجديدة"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <Input
          aria-label="تأكيد كلمة السر الجديدة"
          type="password"
          dir="ltr"
          autoComplete="new-password"
          minLength={6}
          required
          placeholder="تأكيد كلمة السر الجديدة"
          value={confirmation}
          onChange={(e) => setConfirmation(e.target.value)}
        />
        <Button
          className="sm:col-span-2 sm:w-fit"
          size="sm"
          type="submit"
          disabled={changePassword.isPending}
        >
          حفظ كلمة السر
        </Button>
      </form>
    </div>
  );
}

function Settings() {
  const s = useScope();
  const account = useQuery(accountQuery);
  const members = useQuery(membersQuery(s));
  const saveName = useSaveDisplayName(s.userId);
  const uploadAvatar = useUploadAvatar(s.userId);
  const avatarInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  useEffect(() => {
    setName(account.data?.displayName ?? "");
  }, [account.data?.displayName]);
  const err = (e: Error) => toast.error(`فشل الحفظ: ${e.message}`);
  const initials = (account.data?.displayName || account.data?.email || "؟")
    .trim()
    .slice(0, 1)
    .toUpperCase();
  return (
    <div className="space-y-4">
      <PageHeader title="الإعدادات" />
      <AccordionBox title="الحساب والملف الشخصي">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative shrink-0">
            <Avatar className="size-20 border-2 border-border">
              <AvatarImage src={account.data?.avatarUrl ?? undefined} alt="صورة الملف الشخصي" />
              <AvatarFallback className="text-xl font-semibold">{initials}</AvatarFallback>
            </Avatar>
            <button
              type="button"
              className="absolute -bottom-1 -end-1 flex size-8 items-center justify-center rounded-full border-2 border-background bg-primary text-primary-foreground shadow-sm"
              onClick={() => avatarInput.current?.click()}
              aria-label="رفع صورة الملف الشخصي"
              disabled={uploadAvatar.isPending}
            >
              <Upload className="size-4" />
            </button>
            <input
              ref={avatarInput}
              className="hidden"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-label="اختيار صورة الملف الشخصي"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                uploadAvatar.mutate(file, {
                  onSuccess: () => toast.success("تم تحديث صورة الملف الشخصي"),
                  onError: err,
                });
              }}
            />
          </div>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs text-muted-foreground">
              صورة الملف الشخصي — JPG أو PNG أو WEBP، بحد أقصى 2 ميجابايت
            </p>
            <p className="text-sm text-muted-foreground" dir="ltr">
              {account.data?.email}
            </p>
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                saveName.mutate(name.trim(), {
                  onSuccess: () => toast.success("تم حفظ الاسم"),
                  onError: err,
                });
              }}
            >
              <Input
                placeholder="الاسم المعروض"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Button size="sm" type="submit" disabled={saveName.isPending}>
                حفظ
              </Button>
            </form>
          </div>
        </div>
        <PasswordBox />
      </AccordionBox>

      <IntegrationSections />

      <PixelSettings />

      <AccordionBox title="إعدادات فاتورة الشحن">
        <InvoiceSettingsPanel />
      </AccordionBox>

      <NewWorkspaceBox />

      <AccordionBox title="الأمان والصلاحيات">
        <p className="text-sm">
          دورك في مساحة العمل: <strong>{ROLE[s.role] ?? s.role}</strong>
        </p>
        {members.isLoading ? (
          <LoadingState rows={1} />
        ) : members.error ? (
          <ErrorState error={members.error} />
        ) : (
          <div className="space-y-1">
            {members.data?.map((m) => (
              <div key={m.id} className="flex justify-between text-sm">
                <span>{m.user_id === s.userId ? "أنت" : "عضو"}</span>
                <span className="text-muted-foreground">
                  {ROLE[m.role]} · {m.status === "active" ? "نشط" : "مؤرشف"}
                </span>
              </div>
            ))}
          </div>
        )}
      </AccordionBox>
    </div>
  );
}
