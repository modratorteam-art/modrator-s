// Messenger handover conflict: workspace alert + Settings troubleshooting card (closed by default).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, ExternalLink } from "lucide-react";
import { useScope } from "@/lib/scope";
import { useCheckChannel, useHandoverAlert } from "@/lib/integrations";
import { META_ADVANCED_MESSAGING_URL, META_AUTOMATED_RESPONSES_URL } from "@/core/channels/meta";
import { AccordionBox } from "@/components/app/accordion-box";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";

export const TROUBLESHOOT_HANDOVER_ID = "troubleshoot-handover";

/** Presentational alert (tested). */
export function HandoverAlertView({
  pageName,
  link,
}: {
  pageName: string | null;
  link: ReactNode;
}) {
  return (
    <Alert variant="destructive" className="mb-4 bg-destructive/5" dir="rtl">
      <AlertTriangle className="size-4" />
      <AlertTitle>تنبيه: تعارض في التحكم برسائل فيسبوك</AlertTitle>
      <AlertDescription className="space-y-1 text-foreground">
        <p>تعذر إرسال بعض الردود الآلية لأن تطبيقًا آخر يتحكم حاليًا في المحادثة.</p>
        {pageName && <p className="text-xs text-muted-foreground">الصفحة: {pageName}</p>}
        {link}
      </AlertDescription>
    </Alert>
  );
}

/** Shown at the top of the app only when this workspace's Messenger page has a recent unresolved conflict. */
export function HandoverAlert() {
  const s = useScope();
  const q = useQuery(useHandoverAlert()(s));
  if (!q.data?.active) return null;
  return (
    <HandoverAlertView
      pageName={q.data.pageName ?? q.data.pageId}
      link={
        <Link
          to="/app/health"
          hash={TROUBLESHOOT_HANDOVER_ID}
          className="inline-block font-medium text-destructive underline-offset-4 hover:underline"
        >
          عرض خطوات الحل السريع ←
        </Link>
      }
    />
  );
}

type CheckResult = { ok: boolean; error: string | null } | null;

function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 break-all text-brand underline-offset-4 hover:underline"
    >
      {children}
      <ExternalLink className="size-3 shrink-0" />
    </a>
  );
}

/** Presentational card (tested): steps, page name, separate connection vs. conversation-control status. */
export function HandoverTroubleshootView(p: {
  highlighted: boolean;
  pageName: string | null;
  conflictActive: boolean;
  conflictAt: string | null;
  canRecheck: boolean;
  checking: boolean;
  result: CheckResult;
  onRecheck: () => void;
}) {
  return (
    <AccordionBox
      id={TROUBLESHOOT_HANDOVER_ID}
      title="السبب 1 لتعطل الرسائل: تعارض مع ردود فيسبوك التلقائية (قفل المحادثة)"
      className={cn(
        "scroll-mt-16 transition-shadow",
        p.highlighted && "ring-2 ring-brand ring-offset-2 ring-offset-background",
      )}
    >
      <div
        data-highlighted={p.highlighted ? "true" : "false"}
        className="space-y-4 text-sm leading-relaxed"
        dir="rtl"
      >
        <section className="space-y-2">
          <h3 className="font-semibold">المشكلة ببساطة</h3>
          <p>
            أحيانًا يكون هناك تطبيق آخر يتحكم في محادثات صفحة فيسبوك، مثل Meta Business Suite أو أحد
            تطبيقات الرد الآلي أو أنظمة خدمة العملاء الأخرى.
          </p>
          <p>
            في هذه الحالة قد يسمح فيسبوك لتطبيقنا باستقبال بعض أحداث المحادثة، لكنه يمنعه من إرسال
            الرد بسبب قواعد التحكم في المحادثات (Handover Protocol).
          </p>
          <p>هذا لا يعني بالضرورة وجود مشكلة في اتصال الصفحة أو في الذكاء الاصطناعي.</p>
          <p className="text-muted-foreground">
            الردود الفورية (Instant Reply) أو أتمتة الإعلانات من الأسباب المحتملة، لكنها ليست السبب
            المؤكد في كل حالة.
          </p>
        </section>

        <section className="space-y-3">
          <h3 className="font-semibold">خطوات الحل</h3>
          {p.pageName && (
            <p className="rounded-md bg-muted px-3 py-2">
              الصفحة المربوطة: <strong>{p.pageName}</strong> — اخترها بنفس الاسم داخل إعدادات
              فيسبوك.
            </p>
          )}

          <div className="space-y-3 rounded-lg border border-brand/40 bg-brand/5 p-3">
            <h4 className="font-medium">إذا كنت تستخدم الموبايل</h4>
            <p>
              روابط فيسبوك قد لا تفتح المكان الصحيح من الموبايل، لأن فيسبوك يحوّلها إلى النسخة
              المختصرة أو إلى حسابك الشخصي فتختفي إعدادات الصفحة. استخدم إحدى الطريقتين:
            </p>

            <div className="space-y-1">
              <h5 className="font-medium">الطريقة الأولى: تطبيق Meta Business Suite (الأسهل)</h5>
              <ol className="list-decimal space-y-1 ps-5">
                <li>
                  افتح تطبيق Meta Business Suite، واضغط على اسم الصفحة أعلى الشاشة وتأكد أنها
                  صفحتك{p.pageName ? ` «${p.pageName}»` : ""}.
                </li>
                <li>اضغط على «المزيد» (More) أو أيقونة القائمة أسفل الشاشة.</li>
                <li>اضغط على «الإعدادات» (Settings).</li>
                <li>اختر «الردود التلقائية» (Automated Responses).</li>
                <li>
                  أوقف «الرد الفوري» (Instant Reply) و«رسالة عدم التواجد» (Away Message) وأي أتمتة
                  محادثات أخرى مفعّلة.
                </li>
              </ol>
              <p className="text-xs text-muted-foreground">
                إعداد Primary Receiver قد لا يظهر داخل التطبيق؛ لمراجعته استخدم الطريقة الثانية.
              </p>
            </div>

            <div className="space-y-1">
              <h5 className="font-medium">الطريقة الثانية: متصفح الموبايل (Chrome أو Safari)</h5>
              <ol className="list-decimal space-y-1 ps-5">
                <li>افتح المتصفح وتأكد أنك مسجّل الدخول إلى فيسبوك.</li>
                <li>
                  فعّل «طلب موقع سطح المكتب» (Request Desktop Site): في Chrome من زر النقاط الثلاث،
                  وفي Safari من زر aA.
                </li>
                <li>بدّل الحساب إلى بروفايل الصفحة (Switch to Page).</li>
                <li>
                  بعد ذلك افتح روابط «الخيار الأول» و«الخيار الثاني» الموجودة بالأسفل من نفس
                  المتصفح.
                </li>
                <li>
                  في قسم Handover Protocol أو تطبيقات المراسلة، تأكد أن تطبيق منصتنا هو المستقبل
                  الرئيسي (Primary Receiver).
                </li>
              </ol>
            </div>
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <h4 className="font-medium">الخيار الأول: مراجعة الردود التلقائية في فيسبوك</h4>
            <ol className="list-decimal space-y-1 ps-5">
              <li>افتح إعدادات الردود التلقائية في Meta Business Suite.</li>
              <li>راجع إعدادات Instant Reply والرسائل الترحيبية وأتمتة المحادثات.</li>
              <li>إذا كانت هذه الأتمتة تتعارض مع الردود الآلية من منصتنا، أوقفها أو عدّلها.</li>
              <li>أعد اختبار استقبال وإرسال رسالة جديدة.</li>
            </ol>
            <p className="text-xs text-muted-foreground">
              إيقاف الرد الفوري (Instant Reply) خطوة للفحص، وليس حلًا مضمونًا لكل حالات تعارض التحكم
              في المحادثة.
            </p>
            <ExtLink href={META_AUTOMATED_RESPONSES_URL}>فتح إعدادات الردود التلقائية</ExtLink>
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <h4 className="font-medium">الخيار الثاني: مراجعة إعدادات التحكم في المحادثات</h4>
            <ol className="list-decimal space-y-1 ps-5">
              <li>افتح إعدادات المراسلات المتقدمة لصفحتك.</li>
              <li>ابحث عن قسم Handover Protocol.</li>
              <li>راجع التطبيق المحدد باعتباره Primary Receiver.</li>
              <li>إذا كانت سياسة عملك تسمح بذلك، اجعل تطبيق منصتنا هو Primary Receiver.</li>
              <li>احفظ التغييرات ثم اختبر المحادثات مجددًا.</li>
            </ol>
            <p className="text-xs text-muted-foreground">
              افتح الرابط وأنت تستخدم فيسبوك باسم الصفحة{p.pageName ? ` «${p.pageName}»` : ""}. قد
              لا يظهر خيار Primary Receiver لكل صفحة أو لكل تطبيق.
            </p>
            <ExtLink href={META_ADVANCED_MESSAGING_URL}>فتح إعدادات المراسلات المتقدمة</ExtLink>
          </div>

          <div className="rounded-lg border border-dashed p-3">
            <h4 className="font-medium">ملاحظة مهمة</h4>
            <p>
              إذا استمرت المشكلة بعد مراجعة الإعدادات، فقد يكون هناك تطبيق آخر يحتفظ بالتحكم في
              محادثة معينة. في هذه الحالة يجب مراجعة المحادثة من إعدادات الصفحة أو التواصل مع دعم
              Meta.
            </p>
          </div>
        </section>

        <section className="space-y-2 rounded-lg bg-muted/50 p-3">
          <p>
            حالة التحكم في المحادثات:{" "}
            {p.conflictActive ? (
              <strong className="text-destructive">
                يوجد تعارض حديث لم يُحل بعد
                {p.conflictAt ? ` (آخر مرة: ${fmtDate(p.conflictAt)})` : ""}
              </strong>
            ) : (
              "لا يوجد تعارض حديث مسجّل"
            )}
          </p>
          {p.canRecheck && (
            <Button size="sm" variant="outline" disabled={p.checking} onClick={p.onRecheck}>
              {p.checking ? "جارٍ الفحص…" : "إعادة فحص اتصال الصفحة"}
            </Button>
          )}
          {p.result && (
            <div role="status" className="space-y-1">
              <p className={p.result.ok ? "" : "text-destructive"}>
                اتصال الصفحة:{" "}
                {p.result.ok
                  ? "سليم — تفويض الصفحة صالح."
                  : `تعذر التحقق — ${p.result.error ?? "فشل الفحص"}`}
              </p>
              <p className="text-xs text-muted-foreground">
                تم فحص اتصال الصفحة فقط، وهذا لا يثبت أن تطبيقنا يتحكم في كل المحادثات. للتأكد، أرسل
                رسالة جديدة إلى الصفحة وتحقق من وصول الرد.
              </p>
            </div>
          )}
        </section>
      </div>
    </AccordionBox>
  );
}

/** Settings card wired to the workspace's own page status and the existing connection check. */
export function HandoverTroubleshootCard({ canEdit }: { canEdit: boolean }) {
  const s = useScope();
  const q = useQuery(useHandoverAlert()(s));
  const check = useCheckChannel(s);
  const [result, setResult] = useState<CheckResult>(null);
  const hash = useLocation({ select: (l) => l.hash });
  const highlighted = hash === TROUBLESHOOT_HANDOVER_ID;
  const done = useRef(false);
  useEffect(() => {
    if (!highlighted) {
      done.current = false;
      return;
    }
    if (done.current) return;
    done.current = true;
    document
      .getElementById(TROUBLESHOOT_HANDOVER_ID)
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [highlighted]);
  const recheck = () =>
    check.mutate("messenger", {
      onSuccess: (r) => setResult({ ok: r.ok, error: r.error }),
      onError: (e: Error) => {
        setResult({ ok: false, error: e.message });
        toast.error(e.message);
      },
    });
  return (
    <HandoverTroubleshootView
      highlighted={highlighted}
      pageName={q.data ? (q.data.pageName ?? q.data.pageId) : null}
      conflictActive={!!q.data?.active}
      conflictAt={q.data?.lastAt ?? null}
      canRecheck={canEdit && !!q.data}
      checking={check.isPending}
      result={result}
      onRecheck={recheck}
    />
  );
}
