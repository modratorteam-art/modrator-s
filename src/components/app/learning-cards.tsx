// Manual learning cards shared by the learning page and the conversations "needs human" tab.
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { learningQuery, knowledgeConflictsQuery, useResolveKnowledgeConflict, useApproveCandidate, useRejectCandidate, itemVariantsQuery, closeCandidate, matchField, type Candidate } from "@/lib/learning";
import { LEARN_SECTIONS, LEARN_KIND_LABELS, type ConflictChoice, type LearnSection } from "@/core/learning";
import { catalogListQuery } from "@/lib/catalog";
import { dataFieldsQuery } from "@/lib/fields";
import { guidanceQuery } from "@/lib/guidance";
import { CardEditor, emptyCard } from "@/components/app/guidance-card-editor";
import { TitleCombobox } from "@/components/app/title-combobox";
import { MultiSelect } from "@/components/app/multi-select";
import { useCustomFields } from "@/components/app/dynamic-fields";
import { Field, LoadingState, ErrorState, EmptyState } from "@/components/app/states";
import { fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const sel = "h-9 rounded-md border bg-background px-2 text-sm";

export function CandidateCard({ c, onGuidance, collapsible = false }: { c: Candidate; onGuidance: () => void; collapsible?: boolean }) {
  const s = useScope();
  const approve = useApproveCandidate(s);
  const reject = useRejectCandidate(s);
  const items = useQuery(catalogListQuery(s));
  const fields = useQuery(dataFieldsQuery(s));
  const [section] = useState<LearnSection>(c.section); // classified by the AI on approval, never by the user
  const [title, setTitle] = useState(c.question.slice(0, 120));
  const [body, setBody] = useState("");
  const [itemId, setItemId] = useState<string | null>(c.section === "product" || c.section === "variant" ? c.itemId : null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [conditions, setConditions] = useState("");
  const [resolution, setResolution] = useState("");
  // Same form as a guidance card (title · description · applies to · don't · resolve + the guidance template's custom fields).
  const [itemIds, setItemIds] = useState<string[]>(c.itemId && (c.section === "product" || c.section === "variant") ? [c.itemId] : []);
  const [dontText, setDontText] = useState("");
  const cf = useCustomFields("guidance", null);
  const guidanceList = useQuery(guidanceQuery(s));
  const variants = useQuery(itemVariantsQuery(s, section === "variant" ? itemId : null));
  const [expanded, setExpanded] = useState(!collapsible);
  const canEdit = s.role === "owner" || s.role === "admin";
  // Attribute questions on a product target the matching form field; missing field → owner is told to add it.
  const field = section === "product" ? matchField(fields.data ?? [], c.attribute) : null;
  const itemName = (items.data ?? []).find((i) => i.id === itemId)?.name ?? c.itemName;
  const target = section === "product" ? (field ? `خانة «${field.label}» في منتج ${itemName ?? "—"}` : `خانة مناسبة في منتج ${itemName ?? "—"} (تُنشأ تلقائيًا عند الحاجة)`)
    : section === "variant" ? `متغيرات منتج ${itemName ?? "—"}` : LEARN_SECTIONS.find((x) => x.id === section)?.label;

  const run = (choice?: ConflictChoice) => {
    if (section === "guidance") { onGuidance(); return; }
    approve.mutate({ candidate: c, section, title, body, itemId, variantId, choice, fieldId: field?.id ?? null, conditions, resolution, dontText, itemIds }, {
      onSuccess: async (r) => {
        if (r.status === "conflict") { setConflict(r.existing); toast.warning("توجد معلومة حالية — اختر طريقة حل التعارض"); return; }
        if (r.guidanceCardId) { try { await cf.persist(r.guidanceCardId); } catch (e) { toast.error((e as Error).message); } }
        const parts = ["تم الاعتماد وأُضيف كبطاقة توجيه"];
        if (r.fieldCreated) parts.push(`أُنشئت خانة «${r.fieldCreated.label}» تلقائيًا`);
        else if (r.target.kind === "field_value" && r.target.fieldLabel) parts.push(`حُفظ في خانة «${r.target.fieldLabel}»`);
        if (r.delivered) { parts.push("وأُرسل الرد للعميل مع تشغيل الرد الآلي"); toast.success(parts.join("، ")); }
        else toast.warning(`${parts.join("، ")} — لكن تعذّر إرسال الرد${r.deliveryError ? `: ${r.deliveryError}` : ""}`);
      },
      onError: (e) => toast.error(e.message),
    });
  };
  const ready = !!body.trim() && conflict === null;
  const resolved = !!resolution.trim();
  const openLink = c.isTest
    ? <Link to="/app/sandbox/$id" params={{ id: c.conversationId }}>فتح المحادثة</Link>
    : <Link to="/app/conversations/$id" params={{ id: c.conversationId }}>فتح المحادثة</Link>;

  return (
    <Card className={collapsible ? "overflow-hidden p-0 shadow-sm" : "space-y-3 p-4 shadow-sm"}>
      {collapsible && (
        <Button
          type="button"
          variant="ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="h-auto w-full justify-between whitespace-normal rounded-none px-4 py-4 text-start transition-colors hover:bg-muted/50"
        >
          <span className="min-w-0 space-y-2">
            <span className="block text-xs text-muted-foreground">احتياج العميل</span>
            <span className="block font-medium">{c.question}</span>
            <span className="block text-xs text-muted-foreground">سؤاله كما كتبه</span>
            <span className="block text-sm">{c.rawMessage}</span>
          </span>
          <ChevronDown className={`mt-1 size-4 shrink-0 text-muted-foreground transition-transform ${expanded ? "rotate-180" : ""}`} />
        </Button>
      )}
      {(!collapsible || expanded) && <div className={collapsible ? "space-y-3 border-t p-4" : "space-y-3"}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">{LEARN_KIND_LABELS[c.kind]}</Badge>
        {itemId && itemName && <Badge variant="secondary">{itemName}</Badge>}
        {c.isTest && <Badge variant="outline">تجربة</Badge>}
      </div>
      <div className="rounded-md bg-muted/50 p-3">
        <p className="text-xs text-muted-foreground">احتياج العميل الفعلي</p>
        <p className="font-medium">{c.question}</p>
        {c.rawMessage !== c.question && <p className="mt-1 text-xs text-muted-foreground">رسالته كما كتبها: «{c.rawMessage}»</p>}
      </div>
      <p className="text-xs text-muted-foreground">{c.customerName ?? "عميل"} — {fmtDate(c.createdAt)}{c.holdReason ? ` · ${c.holdReason}` : ""}</p>

      {section === "guidance" ? (
        <p className="text-sm text-muted-foreground">هذا موقف يحتاج قاعدة تصرف — اضغط «اعتماد» لإنشاء بطاقة توجيه.</p>
      ) : (
        <div className="space-y-3">
          <Field label="عنوان البطاقة (الحالة التي تستدعي التصرف)"><TitleCombobox value={title} onChange={setTitle} options={[...(guidanceList.data?.cards ?? []).map((g) => g.title ?? ""), ...(guidanceList.data?.situations ?? []).map((x) => x.name)]} /></Field>
          <Field label="وصف البطاقة (الرد الصحيح)"><Textarea rows={3} placeholder={c.attribute && itemName ? `اكتب ${c.attribute} لـ ${itemName}` : "اكتب الرد الصحيح"} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
          <div className="space-y-1.5">
            <span className="text-sm font-medium">تسري على</span>
            <MultiSelect options={(items.data ?? []).map((i) => ({ id: i.id, name: i.name }))} value={itemIds} onChange={setItemIds} placeholder="عام (كل الخدمات والمنتجات)" />
          </div>
          <Field label="لا تفعل (اختياري)"><Textarea rows={2} value={dontText} onChange={(e) => setDontText(e.target.value)} /></Field>
          <Field label="ضوابط تفعيل الاعتماد (اختياري)"><Textarea rows={2} disabled={!body.trim()} placeholder={body.trim() ? "متى يُستخدم هذا الرد؟ مثال: يطبق على المنتجات غير المستعملة خلال 14 يوم" : "اكتب الرد أولًا"} value={conditions} onChange={(e) => setConditions(e.target.value)} /></Field>
          {conflict === null && <Field label="فك التعارض (اختياري)"><Textarea rows={2} value={resolution} onChange={(e) => setResolution(e.target.value)} /></Field>}
          {cf.inputs}
        </div>
      )}
      {section !== "guidance" && <p className="text-xs text-muted-foreground">سيُحفظ في: {target}</p>}

      {section === "variant" && (
        <select className={sel} value={variantId ?? ""} onChange={(e) => setVariantId(e.target.value || null)}>
          <option value="">اختر المتغير…</option>
          {(variants.data ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      )}

      {conflict !== null && (
        <div className="space-y-2 rounded-md border border-destructive/40 p-2 text-sm">
          <p><strong>الحالية:</strong> {conflict || "—"}</p>
          <p><strong>الجديدة:</strong> {body || "—"}</p>
          <label className="grid gap-1">فك التعارض
            <Textarea rows={2} placeholder="اكتب كيف يُفك التعارض. مثال: الرد الجديد يلغي القديم للطلبات بعد 2026" value={resolution} onChange={(e) => setResolution(e.target.value)} />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => run("replace")} disabled={approve.isPending || !resolved}>استبدال الحالية</Button>
            <Button size="sm" variant="secondary" onClick={() => run("merge")} disabled={approve.isPending || !resolved}>دمج الاثنين</Button>
            <Button size="sm" variant="outline" onClick={() => run("keep")} disabled={approve.isPending || !resolved}>الإبقاء على الحالية</Button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap gap-2 pt-1">
        {canEdit && <Button size="sm" disabled={approve.isPending || (section !== "guidance" && !ready)} onClick={() => run()}>اعتماد</Button>}
        <Button size="sm" variant="ghost" disabled={reject.isPending} onClick={() => reject.mutate(c.id, { onSuccess: () => toast.success("تم الإلغاء — لم تتغير البيانات الرسمية"), onError: (e) => toast.error(e.message) })}>إلغاء</Button>
        <Button size="sm" variant="ghost" asChild>{openLink}</Button>
      </div>
      </div>}
    </Card>
  );
}

export function ConflictCards() {
  const s = useScope();
  const q = useQuery(knowledgeConflictsQuery(s));
  const resolve = useResolveKnowledgeConflict();
  const canEdit = s.role === "owner" || s.role === "admin";
  const list = q.data ?? [];
  const act = (c: (typeof list)[number], choice: "a" | "b" | "merge") =>
    resolve.mutate({ c, choice }, { onSuccess: () => toast.success("تم فك التعارض — الرد الآخر أُوقف ولم يُحذف"), onError: (e) => toast.error(e.message) });
  return (
    <>
        {list.map((c) => (
          <Card key={c.a.id + c.b.id} className="space-y-2 p-4 text-sm shadow-sm">
            <p className="text-muted-foreground">هذا الرد كان معتمدًا مسبقًا، لكن لاحظنا تعارضًا بينه وبين رد آخر في النظام ({c.reason}).</p>
            <div className="rounded-md bg-muted/50 p-2"><p className="font-semibold">{c.a.title}</p><p>{c.a.body}</p></div>
            <div className="rounded-md bg-muted/50 p-2"><p className="font-semibold">{c.b.title}</p><p>{c.b.body}</p></div>
            {canEdit && <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={resolve.isPending} onClick={() => act(c, "a")}>اعتماد الأول</Button>
              <Button size="sm" variant="secondary" disabled={resolve.isPending} onClick={() => act(c, "b")}>اعتماد الثاني</Button>
              <Button size="sm" variant="outline" disabled={resolve.isPending} onClick={() => act(c, "merge")}>دمج الاثنين</Button>
            </div>}
          </Card>
        ))}
    </>
  );
}

/** Guidance editor for a "guidance" candidate; closes the candidate once the card is saved. */
export function CandidateGuidanceEditor({ c, onClose }: { c: Candidate; onClose: () => void }) {
  const s = useScope();
  const guidance = useQuery(guidanceQuery(s));
  const items = useQuery(catalogListQuery(s));
  const qc = useQueryClient();
  if (!guidance.data) return null;
  return (
    <CardEditor draft={{ ...emptyCard, title: c.question.slice(0, 80) }} situations={guidance.data.situations}
      items={(items.data ?? []).map((i) => ({ id: i.id, name: i.name }))} cards={guidance.data.cards}
      onClose={onClose}
      onSaved={async () => { await closeCandidate(s, c.id).catch(() => {}); qc.invalidateQueries({ queryKey: ["learning"] }); onClose(); }}
      context={<div className="rounded-lg border bg-muted/40 p-3 text-sm"><p className="font-semibold">{c.customerName ?? "عميل"}</p><p className="text-muted-foreground">{c.question}</p>{c.rawMessage !== c.question && <p className="text-xs text-muted-foreground">«{c.rawMessage}»</p>}</div>} />
  );
}

/** Flat list (no accordions) of every learning card awaiting a decision. */
export function NeedsHumanCards() {
  const s = useScope();
  const q = useQuery(learningQuery(s));
  const conflicts = useQuery(knowledgeConflictsQuery(s));
  const [guidanceFor, setGuidanceFor] = useState<Candidate | null>(null);
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const list = q.data ?? [];
  return (
    <div dir="rtl" className="space-y-3">
      <ConflictCards />
      {!list.length && !(conflicts.data ?? []).length && <EmptyState title="لا توجد بطاقات تحتاج تدخلًا" hint="كل الأسئلة تم الرد عليها." />}
      {list.map((c) => <CandidateCard key={c.id} c={c} onGuidance={() => setGuidanceFor(c)} collapsible />)}
      {guidanceFor && <CandidateGuidanceEditor c={guidanceFor} onClose={() => setGuidanceFor(null)} />}
    </div>
  );
}
