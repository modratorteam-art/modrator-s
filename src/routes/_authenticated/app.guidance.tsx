/* eslint-disable @typescript-eslint/no-explicit-any */
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChevronDown, Edit3, Layers3, Plus, Save, Trash2, WandSparkles } from "lucide-react";
import { useScope } from "@/lib/scope";
import { guidanceCardsQuery, guidanceCapabilitiesQuery, useGuidanceActions } from "@/lib/guidance";
import { usePlatformRole } from "@/lib/billing";
import { guidanceCardLabels, guidanceScopeLabels, type GuidanceCard } from "@/core/guidance/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Confirm, EmptyState, ErrorState, LoadingState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/guidance")({
  head: () => ({
    meta: [
      { title: "بطاقات التوجيه — Modrator" },
      { name: "description", content: "إنشاء وإدارة بطاقات توجيه مستقلة لمحرك الرد الآلي" },
    ],
  }),
  component: GuidancePage,
});

function GuidancePage() {
  const scope = useScope();
  const cards = useQuery(guidanceCardsQuery(scope));
  const capabilities = useQuery(guidanceCapabilitiesQuery(scope));
  const platformRole = usePlatformRole();
  const actions = useGuidanceActions(scope);
  const [source, setSource] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<GuidanceCard>>({});
  const canEdit = scope.role === "owner" || scope.role === "admin";
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!source.trim()) return;
    actions.create.mutate(source.trim(), {
      onSuccess: (rows) => {
        setSource("");
        toast.success(`تم إنشاء ${rows.length} بطاقة مستقلة`);
      },
      onError: (e) => toast.error(e.message),
    });
  };
  if (cards.isLoading) return <LoadingState rows={5} />;
  if (cards.error) return <ErrorState error={cards.error} onRetry={() => cards.refetch()} />;
  const list = (cards.data ?? []) as GuidanceCard[];
  return (
    <div dir="rtl" className="space-y-5">
      <PageHeader
        title="بطاقات التوجيه"
        subtitle="حوّل تعليماتك المكتوبة إلى بطاقات مستقلة يفهمها محرك الرد الآلي."
        action={
          <Button asChild variant="outline" size="sm">
            <Link to="/app/guidance-architecture">كيف تُنشأ البطاقات؟</Link>
          </Button>
        }
      />
      {canEdit && (
        <Card className="overflow-hidden border-primary/20 bg-[image:var(--gradient-form-backdrop)] p-4 shadow-sm">
          <form className="space-y-3" onSubmit={submit}>
            <div className="flex items-center gap-2">
              <WandSparkles className="size-5 text-primary" />
              <h2 className="font-display text-lg font-bold">أنشئ بطاقات من تعليمات واحدة</h2>
            </div>
            <p className="text-sm text-muted-foreground">
              اكتب المعلومات أو القواعد كما تريدها. سيقوم النظام بتفكيك النص إلى بطاقات ذرية مستقلة
              والتحقق من المسار المدعوم.
            </p>
            <Textarea
              value={source}
              onChange={(e) => setSource(e.target.value)}
              maxLength={20000}
              required
              placeholder="مثال: إذا سأل العميل عن الشحن، أخبره بالمناطق المسجلة فقط. وعند وجود شكوى، أحل المحادثة لموظف."
              className="min-h-32 bg-card"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">
                {source.length.toLocaleString("ar-EG")} / 20,000
              </span>
              <Button type="submit" disabled={actions.create.isPending || !source.trim()}>
                <WandSparkles className="size-4" />
                {actions.create.isPending ? "جارٍ التحليل…" : "إنشاء"}
              </Button>
            </div>
          </form>
        </Card>
      )}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">البطاقات الحالية</h2>
          <p className="text-sm text-muted-foreground">
            كل بطاقة مستقلة ويمكن تعديلها دون التأثير على غيرها.
          </p>
        </div>
        <Badge variant="secondary">{list.length} بطاقة</Badge>
      </div>
      {!list.length ? (
        <EmptyState
          title="لا توجد بطاقات توجيه بعد"
          hint={
            canEdit
              ? "ابدأ بكتابة تعليماتك في النموذج أعلاه."
              : "لا توجد بطاقات نشطة في هذه المساحة."
          }
          action={
            canEdit ? (
              <Button onClick={() => document.querySelector("textarea")?.focus()}>
                <Plus className="size-4" />
                إنشاء بطاقة
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-3">
          {list.map((card) => (
            <GuidanceCardRow
              key={card.id}
              card={card}
              canEdit={canEdit}
              editing={editing === card.id}
              draft={draft}
              setDraft={setDraft}
              onEdit={() => {
                setEditing(card.id);
                setDraft(card);
              }}
              onCancel={() => {
                setEditing(null);
                setDraft({});
              }}
              onSave={() => {
                actions.update.mutate(
                  {
                    id: card.id,
                    patch: {
                      title: draft.title,
                      content: draft.content,
                      priority: Number(draft.priority ?? 50),
                      active: draft.active,
                    },
                  },
                  {
                    onSuccess: () => {
                      setEditing(null);
                      toast.success("تم حفظ البطاقة");
                    },
                    onError: (e) => toast.error(e.message),
                  },
                );
              }}
              onToggle={(active: boolean) =>
                actions.update.mutate({ id: card.id, patch: { active } })
              }
              onDelete={() =>
                actions.remove.mutate(card.id, {
                  onSuccess: () => toast.success("تم حذف البطاقة"),
                  onError: (e) => toast.error(e.message),
                })
              }
            />
          ))}
        </div>
      )}
      {platformRole.data?.isAdmin && (
      <Accordion type="single" collapsible className="rounded-xl border bg-card px-4">
        <AccordionItem value="capabilities" className="border-b-0">
          <AccordionTrigger>
            <span className="flex items-center gap-2">
              <Layers3 className="size-4" />
              سجل القدرات المدعومة
            </span>
          </AccordionTrigger>
          <AccordionContent>
            <div className="grid gap-2 md:grid-cols-3">
              {(capabilities.data ?? []).map((c: any) => (
                <div key={c.id} className="rounded-lg border border-dashed p-3 text-sm">
                  <div className="flex items-center justify-between gap-2">
                    <strong>{c.id}</strong>
                    <Badge variant="outline">{c.stage}</Badge>
                  </div>
                  <p className="mt-1 text-muted-foreground">{c.responsibility}</p>
                  <p className="mt-2 text-xs">
                    الأنواع:{" "}
                    {c.cardTypes
                      .map((x: string) => guidanceCardLabels[x as keyof typeof guidanceCardLabels])
                      .join("، ")}
                  </p>
                </div>
              ))}
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
      )}
    </div>
  );
}

function GuidanceCardRow({
  card,
  canEdit,
  editing,
  draft,
  setDraft,
  onEdit,
  onCancel,
  onSave,
  onToggle,
  onDelete,
}: any) {
  return (
    <Card className={`overflow-hidden p-0 ${!card.active ? "opacity-70" : ""}`}>
      <div className="flex items-start gap-3 p-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold">
              {editing ? (
                <Input
                  value={draft.title ?? ""}
                  onChange={(e) => setDraft((d: any) => ({ ...d, title: e.target.value }))}
                />
              ) : (
                card.title
              )}
            </h3>
            <Badge variant="secondary">
              {guidanceCardLabels[card.card_type as keyof typeof guidanceCardLabels]}
            </Badge>
            <Badge variant="outline">
              {guidanceScopeLabels[card.scope as keyof typeof guidanceScopeLabels]}
            </Badge>
            <Badge variant="outline">أولوية {card.priority}</Badge>
          </div>
          {editing ? (
            <Textarea
              className="mt-3 min-h-28"
              value={draft.content ?? ""}
              onChange={(e) => setDraft((d: any) => ({ ...d, content: e.target.value }))}
            />
          ) : (
            <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">
              {card.content}
            </p>
          )}
        </div>
        {canEdit && (
          <div className="flex shrink-0 items-center gap-1">
            {!editing && (
              <Switch
                checked={card.active}
                onCheckedChange={onToggle}
                aria-label={`تفعيل ${card.title}`}
              />
            )}
            {editing ? (
              <>
                <Button size="icon" variant="ghost" onClick={onSave} aria-label="حفظ">
                  <Save className="size-4" />
                </Button>
                <Button size="icon" variant="ghost" onClick={onCancel} aria-label="إلغاء">
                  ×
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  onClick={onEdit}
                  aria-label={`تعديل ${card.title}`}
                >
                  <Edit3 className="size-4" />
                </Button>
                <Confirm
                  destructive
                  title={`حذف ${card.title}؟`}
                  description="لا يمكن التراجع عن حذف البطاقة."
                  trigger={
                    <Button size="icon" variant="ghost" aria-label={`حذف ${card.title}`}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  }
                  onConfirm={onDelete}
                />
              </>
            )}
          </div>
        )}
      </div>
      <Accordion type="single" collapsible className="border-t px-4">
        <AccordionItem value="details" className="border-b-0">
          <AccordionTrigger className="py-3 text-xs text-muted-foreground">
            <ChevronDown className="size-3" />
            التفاصيل
          </AccordionTrigger>
          <AccordionContent>
            <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
              <span>المسار: {card.target_capability}</span>
              <span>الشروط: {(card.activation?.intents ?? []).join("، ") || "حسب السياق"}</span>
              <span>الكلمات المساعدة: {(card.activation?.keywords ?? []).join("، ") || "—"}</span>
              <span>المصدر: {card.source_reference || "—"}</span>
            </div>
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </Card>
  );
}
