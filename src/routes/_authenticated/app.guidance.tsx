import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronUp, Save, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { accountQuery } from "@/lib/account";
import { definedCardsQuery, useDefinedCardActions } from "@/lib/defined-cards";
import { useAssistantActions } from "@/lib/defined-cards-assistant";
import { getCardDefinition } from "@/core/defined-cards/registry";
import type { CardCategory, StoreCardContent } from "@/core/defined-cards/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ErrorState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/guidance")({
  head: () => ({
    meta: [
      { title: "بطاقات الرد الـ 12 — Modrator" },
      { name: "description", content: "إدارة أسلوب وقواعد الحوار لمحرك الردود الحية." },
    ],
  }),
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery);
    if (account.activeWorkspace) {
      await context.queryClient.ensureQueryData(definedCardsQuery(account.activeWorkspace.id));
    }
  },
  errorComponent: ({ error, reset }) => <ErrorState error={error} onRetry={reset} />,
  component: GuidancePage,
});

type Filter = "all" | CardCategory;

const categoryLabels: Record<CardCategory, string> = {
  intent: "نوايا الشراء والعملاء",
  phase: "نبرة وسياق الحوار",
  flexible: "العروض والخصومات",
};

function GuidancePage() {
  const scope = useScope();
  const { data } = useSuspenseQuery(definedCardsQuery(scope.workspaceId));
  const assistant = useAssistantActions(scope.workspaceId);
  const [merchantText, setMerchantText] = useState("");
  const [lastSummary, setLastSummary] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const cards = data as StoreCardContent[];
  const canEdit = scope.role === "owner" || scope.role === "admin";
  const visible = cards.filter(
    (card) => filter === "all" || getCardDefinition(card.cardId).category === filter,
  );
  const counts = {
    all: cards.length,
    intent: cards.filter((card) => getCardDefinition(card.cardId).category === "intent").length,
    phase: cards.filter((card) => getCardDefinition(card.cardId).category === "phase").length,
    flexible: cards.filter((card) => getCardDefinition(card.cardId).category === "flexible").length,
  };

  const handleApplyInstruction = () => {
    if (!merchantText.trim()) return;
    assistant.distributeAndApply.mutate(merchantText, {
      onSuccess: (result) => {
        setMerchantText("");
        setLastSummary(result.summaryMessage);
        toast.success("تم تطبيق التوجيه بنجاح");
      },
      onError: (error) => toast.error(error.message),
    });
  };

  return (
    <div
      dir="rtl"
      className="max-w-full space-y-6 overflow-hidden break-words [overflow-wrap:anywhere]"
    >
      <PageHeader
        title="بطاقات الرد الـ 12 (أسلوب وقواعد الحوار)"
        subtitle="المقابل الحواري لبيانات الكتالوج والسياسات؛ يقرأ محرك الردود هذه البطاقات فقط."
      />
      {canEdit && (
        <Card className="border-primary/20 bg-muted/30 p-4 shadow-xs sm:p-5">
          <div className="space-y-3">
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles className="size-4 shrink-0 text-primary" />
              <h2 className="min-w-0 text-sm font-semibold sm:text-base">إضافة توجيه ذكي للمتجر</h2>
            </div>
            <p className="text-xs leading-5 text-muted-foreground">
              اكتب تعليماتك هنا لتطبيقها مباشرة على البطاقات الـ12 وأسعار ومناطق الشحن والمنتجات
              الموجودة (الوصف والسعر والمتغيرات)، مع الحفاظ على التعليمات السابقة ودون إنشاء منتجات
              جديدة.
            </p>
            <Textarea
              value={merchantText}
              onChange={(event) => setMerchantText(event.target.value)}
              maxLength={20000}
              rows={3}
              className="w-full max-w-full resize-y bg-background text-sm"
              placeholder="مثال: رحب بالعملاء بذوق واسألهم عن طلبهم، والشحن للقاهرة والجيزة يستغرق يومين عمل..."
            />
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-[11px] text-muted-foreground">
                {merchantText.length.toLocaleString("ar-EG")} / 20,000 حرف
              </span>
              <Button
                type="button"
                size="sm"
                disabled={assistant.distributeAndApply.isPending || !merchantText.trim()}
                onClick={handleApplyInstruction}
                className="max-w-full gap-1.5"
              >
                <Sparkles className="size-3.5" />
                {assistant.distributeAndApply.isPending
                  ? "جارٍ الحفظ والتوزيع…"
                  : "حفظ وتوزيع التوجيه"}
              </Button>
            </div>
            {lastSummary && (
              <div className="flex min-w-0 items-start gap-1.5 rounded-md border border-primary/20 bg-background/80 p-2.5 text-xs text-muted-foreground">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                <span className="break-words leading-5">{lastSummary}</span>
              </div>
            )}
          </div>
        </Card>
      )}
      <div
        className="flex min-w-0 flex-wrap gap-1.5 sm:gap-2"
        role="tablist"
        aria-label="تصفية البطاقات"
      >
        {(["all", "intent", "phase", "flexible"] as const).map((value) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant={filter === value ? "default" : "outline"}
            role="tab"
            aria-selected={filter === value}
            onClick={() => setFilter(value)}
            className="h-8 max-w-full px-2.5 text-xs sm:px-3 sm:text-sm"
          >
            {value === "all" ? "الكل" : categoryLabels[value]} ({counts[value]})
          </Button>
        ))}
      </div>
      <div className="max-w-full space-y-3 overflow-hidden">
        {visible.map((card) => (
          <DefinedCardEditor
            key={card.cardId}
            card={card}
            canEdit={canEdit}
            workspaceId={scope.workspaceId}
          />
        ))}
      </div>
    </div>
  );
}

function DefinedCardEditor({
  card,
  workspaceId,
  canEdit,
}: {
  card: StoreCardContent;
  workspaceId: string;
  canEdit: boolean;
}) {
  const definition = getCardDefinition(card.cardId);
  const actions = useDefinedCardActions(workspaceId);
  const [isOpen, setIsOpen] = useState(false);
  const [instructions, setInstructions] = useState(card.instructions);
  const [isActive, setIsActive] = useState(card.isActive);

  useEffect(() => {
    setInstructions(card.instructions);
    setIsActive(card.isActive);
  }, [card.instructions, card.isActive]);

  const save = () => {
    actions.saveCard.mutate(
      { cardId: card.cardId, instructions, examples: card.examples ?? [], isActive },
      {
        onSuccess: () => toast.success("تم حفظ تعديلات البطاقة"),
        onError: (error) => toast.error(error.message),
      },
    );
  };

  return (
    <Card
      className={`max-w-full overflow-hidden rounded-xl border transition-opacity ${!isActive ? "bg-muted/20 opacity-60" : "bg-card shadow-xs"}`}
    >
      <Collapsible open={isOpen} onOpenChange={setIsOpen}>
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 p-3.5 sm:flex-nowrap sm:p-4">
          <CollapsibleTrigger asChild>
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-2.5 text-right transition-opacity hover:opacity-80"
              aria-label={`تبديل عرض ${definition.nameAr}`}
            >
              {isOpen ? (
                <ChevronUp className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
                  <h3 className="min-w-0 max-w-full truncate text-sm font-semibold sm:text-base">
                    {definition.nameAr}
                  </h3>
                  <Badge
                    variant="secondary"
                    className="max-w-full text-[10px] font-normal sm:text-xs"
                  >
                    {categoryLabels[definition.category]}
                  </Badge>
                  <Badge
                    variant={isActive ? "default" : "outline"}
                    className="text-[10px] sm:text-xs"
                  >
                    {isActive ? "نشطة" : "متوقفة"}
                  </Badge>
                </div>
              </div>
            </button>
          </CollapsibleTrigger>
          <div
            className="flex shrink-0 items-center pr-1"
            onClick={(event) => event.stopPropagation()}
          >
            <Switch
              checked={isActive}
              onCheckedChange={(value) => {
                setIsActive(value);
                if (canEdit) {
                  actions.saveCard.mutate(
                    {
                      cardId: card.cardId,
                      instructions,
                      examples: card.examples ?? [],
                      isActive: value,
                    },
                    {
                      onError: (error) => {
                        setIsActive(!value);
                        toast.error(error.message);
                      },
                    },
                  );
                }
              }}
              disabled={!canEdit}
              aria-label={`تفعيل ${definition.nameAr}`}
              className="scale-90 sm:scale-100"
            />
          </div>
        </div>
        <CollapsibleContent className="space-y-3.5 border-t px-3.5 pb-4 pt-3 sm:px-4">
          <p className="break-words text-xs leading-5 text-muted-foreground">
            {definition.description}
          </p>
          <div className="min-w-0 space-y-1.5">
            <label
              htmlFor={`${card.cardId}-instructions`}
              className="text-xs font-medium sm:text-sm"
            >
              التوجيه الصريح
            </label>
            <Textarea
              id={`${card.cardId}-instructions`}
              value={instructions}
              onChange={(event) => setInstructions(event.target.value)}
              disabled={!canEdit}
              maxLength={10000}
              className="min-h-28 w-full max-w-full resize-y bg-background text-sm leading-6"
            />
            <p className="text-[11px] text-muted-foreground">
              {instructions.length.toLocaleString("ar-EG")} / 10,000 حرف
            </p>
          </div>
          {canEdit && (
            <Button
              type="button"
              size="sm"
              onClick={save}
              disabled={actions.saveCard.isPending || !instructions.trim()}
              className="w-full max-w-full gap-1.5 text-xs sm:w-auto sm:text-sm"
            >
              <Save className="size-3.5" />
              {actions.saveCard.isPending ? "جارٍ الحفظ…" : "حفظ التعديلات"}
            </Button>
          )}
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}
