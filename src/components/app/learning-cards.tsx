// Manual learning cards shared by the learning page and the conversations "needs human" tab.
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pencil, Maximize2, Lightbulb, Type, MessageSquareText, Target, Ban, Scale } from "lucide-react";
import { FullScreenForm, FormSection, useFormSections } from "@/components/app/form-shell";
import { toast } from "sonner";
import { useScope } from "@/lib/scope";
import { learningQuery, knowledgeConflictsQuery, useResolveKnowledgeConflict, useApproveCandidate, useReuseGuidance, useRejectCandidate, useDeleteCandidate, useApprovalQueue, itemVariantsQuery, closeCandidate, matchField, type Candidate } from "@/lib/learning";
import { LEARN_SECTIONS, type LearnSection } from "@/core/learning";
import { catalogListQuery } from "@/lib/catalog";
import { dataFieldsQuery } from "@/lib/fields";
import { guidanceQuery } from "@/lib/guidance";
import { CardEditor, emptyCard, AppliesTo } from "@/components/app/guidance-card-editor";
import { TitleCombobox } from "@/components/app/title-combobox";
import { GuidanceMediaEditor } from "@/components/app/guidance-media-editor";
import { parseAttachments, type Attachment } from "@/core/media";
import { Field, LoadingState, ErrorState, EmptyState, Confirm } from "@/components/app/states";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const sel = "h-9 rounded-md border border-brand/35 bg-background px-2 text-sm";

export function CandidateCard({ c, onGuidance }: { c: Candidate; onGuidance: () => void }) {
  const s = useScope();
  const approve = useApproveCandidate(s);
  const reuse = useReuseGuidance(s);
  const queue = useApprovalQueue();
  // Picking an existing card's title loads that card into the form; approving then updates the same card.
  const [linkedCardId, setLinkedCardId] = useState<string | null>(null);
  const reject = useRejectCandidate(s);
  const remove = useDeleteCandidate(s);
  const items = useQuery(catalogListQuery(s));
  const fields = useQuery(dataFieldsQuery(s));
  const [section] = useState<LearnSection>(c.section); // classified by the AI on approval, never by the user
  const [title, setTitle] = useState(""); // must be picked from the list or created — never prefilled
  const [body, setBody] = useState("");
  const [itemId, setItemId] = useState<string | null>(c.section === "product" || c.section === "variant" ? c.itemId : null);
  const [variantId, setVariantId] = useState<string | null>(null);
  const [conditions, setConditions] = useState("");
  const [general, setGeneral] = useState(false);
  // Same form as a guidance card (title · description · applies to · don't · owner conditions) — no extra custom fields here.
  const [itemIds, setItemIds] = useState<string[]>(c.itemId && (c.section === "product" || c.section === "variant") ? [c.itemId] : []);
  const [dontText, setDontText] = useState("");
  const [media, setMedia] = useState<Attachment[]>([]);
  const [mediaBusy, setMediaBusy] = useState(false);
  const sec = useFormSections();
  const guidanceList = useQuery(guidanceQuery(s));
  const variants = useQuery(itemVariantsQuery(s, section === "variant" ? itemId : null));
  const [open, setOpen] = useState(false);
  const canEdit = s.role === "owner" || s.role === "admin";
  // Attribute questions on a product target the matching form field; missing field → owner is told to add it.
  const field = section === "product" ? matchField(fields.data ?? [], c.attribute) : null;
  const itemName = (items.data ?? []).find((i) => i.id === itemId)?.name ?? c.itemName;
  const target = section === "product" ? (field ? `خانة «${field.label}» في منتج ${itemName ?? "—"}` : `خانة مناسبة في منتج ${itemName ?? "—"} (تُنشأ تلقائيًا عند الحاجة)`)
    : section === "variant" ? `متغيرات منتج ${itemName ?? "—"}` : LEARN_SECTIONS.find((x) => x.id === section)?.label;

  const run = () => {
    if (section === "guidance") { setOpen(false); onGuidance(); return; }
    if (!body.trim()) { sec.open("الرد"); toast.error("الرد إلزامي"); return; }
    if (!itemIds.length && !general) { sec.open("تسري على"); toast.error("حدد «تسري على»: منتجات معينة أو عام"); return; }
    if (!title.trim()) { sec.open("عنوان البطاقة"); toast.error("اختر عنوانًا للبطاقة من القائمة أو أضف عنوانًا جديدًا"); return; }
    const input = { candidate: c, section, title, body, itemId, variantId, fieldId: field?.id ?? null, conditions, dontText, itemIds, media };
    setOpen(false);
    toast.success("تم استلام الاعتماد — يُكمل في الخلفية");
    queue(c.id, () => approve.mutateAsync(input), (r) => {
      if (r.status === "queued") return;
      if (r.status === "conflict") { toast.warning("توجد معلومة حالية مختلفة؛ رجعت البطاقة للقائمة — راجع ملاحظات التعارض في صفحة المحادثات"); return; }
      const parts = ["تم الاعتماد وأُضيف كبطاقة توجيه"];
      if (r.fieldCreated) parts.push(`أُنشئت خانة «${r.fieldCreated.label}» تلقائيًا`);
      else if (r.target.kind === "field_value" && r.target.fieldLabel) parts.push(`حُفظ في خانة «${r.target.fieldLabel}»`);
      if (r.plan === "skip") toast.success(`${parts.join("، ")} — تم الرد على العميل يدويًا بعد هذا السؤال، فأُلغي الرد القديم ولم يُرسل`);
      else if (r.plan === "reprocess" && r.delivered) toast.success(`${parts.join("، ")} — أرسل العميل رسالة أحدث، فأُلغي الرد القديم ورُدّ على آخر رسالة بالبطاقة الجديدة`);
      else if (r.delivered) { parts.push("وأُرسل الرد للعميل مع تشغيل الرد الآلي"); toast.success(parts.join("، ")); }
      else toast.warning(`${parts.join("، ")} — لكن تعذّر إرسال الرد${r.deliveryError ? `: ${r.deliveryError}` : ""}`);
    }, (e) => toast.error(`تعذّر الاعتماد ورجعت البطاقة للقائمة: ${e.message}`));
  };
  const activeCards = (guidanceList.data?.cards ?? []).filter((g) => g.status === "active" && (g.title ?? "").trim());
  const linkedCard = activeCards.find((g) => g.id === linkedCardId) ?? null;
  const onTitle = (v: string) => {
    setTitle(v);
    const match = activeCards.find((g) => (g.title ?? "").trim() === v.trim()) ?? null;
    if (match?.id === linkedCardId) return;
    setLinkedCardId(match?.id ?? null);
    if (match) {
      setBody(match.description ?? "");
      setItemIds(match.item_ids ?? []);
      setGeneral(!(match.item_ids ?? []).length);
      setDontText(match.dont_text ?? "");
      setMedia(parseAttachments(match.do_media));
    }
  };
  const runReuse = () => {
    if (!linkedCard) return;
    if (!body.trim()) { sec.open("الرد"); toast.error("الرد إلزامي"); return; }
    if (!itemIds.length && !general) { sec.open("تسري على"); toast.error("حدد «تسري على»: منتجات معينة أو عام"); return; }
    const cardId = linkedCard.id;
    const edits = { description: body, dont_text: dontText, item_ids: general ? [] : itemIds, do_media: media };
    setOpen(false);
    toast.success("تم استلام الاعتماد — يُكمل في الخلفية");
    queue(c.id, () => reuse.mutateAsync({ draftId: c.id, cardId, edits }), (r) => {
      if (r.status !== "done") return;
      if (r.plan === "skip") toast.success("حُدّثت البطاقة — تم الرد على العميل يدويًا بعد هذا السؤال، فأُلغي الرد القديم ولم يُرسل");
      else if (r.plan === "reprocess" && r.delivered) toast.success("حُدّثت البطاقة — أُلغي الرد القديم ورُدّ على آخر رسالة للعميل بالبطاقة");
      else if (r.delivered) toast.success("حُدّثت نفس البطاقة (بدون نسخة جديدة) وأُرسل رد مصاغ للعميل وعاد الرد الآلي");
      else toast.warning(`حُدّثت البطاقة — لكن تعذّر إرسال الرد${r.deliveryError ? `: ${r.deliveryError}` : ""}`);
    }, (e) => toast.error(`تعذّر الاعتماد ورجعت البطاقة للقائمة: ${e.message}`));
  };
  const openLink = <Link to="/app/conversations/$id" params={{ id: c.conversationId }}>فتح المحادثة</Link>;

  // The reason this card exists: plain text, at most three lines — never a section of its own.
  const reason = <p className="line-clamp-3 pb-4 text-[15px] font-bold leading-relaxed text-gold-ink">{c.question}</p>;

  const footer = (
    <>
      {canEdit && (linkedCard && section !== "guidance"
        ? <Button disabled={reuse.isPending || mediaBusy} onClick={runReuse}>اعتماد</Button>
        : <Button disabled={approve.isPending || mediaBusy} onClick={() => run()}>اعتماد</Button>)}
      <Confirm confirmLabel="تجاهل" onConfirm={() => reject.mutate(c.id, { onSuccess: () => toast.success("تم تجاهل السؤال — لم تتغير البيانات الرسمية"), onError: (e) => toast.error(e.message) })}
        title="تجاهل هذا السؤال؟" description="سيختفي من قائمة التعلم دون اعتماد أي رد. تبقى المحادثة كما هي."
        trigger={<Button variant="outline" disabled={reject.isPending}>تجاهل</Button>} />
      <Button variant="outline" asChild>{openLink}</Button>
      {canEdit && <Confirm destructive confirmLabel="حذف نهائي" onConfirm={() => remove.mutate(c.id, { onSuccess: () => toast.success("تم حذف السؤال نهائيًا"), onError: (e) => toast.error(e.message) })}
        title="حذف السؤال نهائيًا؟" description="سيُحذف هذا السؤال المعلّق تمامًا دون اعتماده. لا يمكن التراجع عن هذا."
        trigger={<Button variant="ghost" className="text-destructive hover:text-destructive" disabled={remove.isPending}>حذف</Button>} />}
      {section !== "guidance" && !title.trim() && <p className="w-full text-xs text-destructive">لا يمكن الاعتماد قبل اختيار عنوان للبطاقة أو إضافة عنوان جديد.</p>}
    </>
  );

  return (
    <>
      <Card className="overflow-hidden border border-border p-0 shadow-soft">
        <button type="button" onClick={() => setOpen(true)}
          className="flex w-full items-start justify-between gap-3 px-4 py-4 text-start transition-colors hover:bg-muted/50">
          <span className="min-w-0 space-y-1.5">
            <span className="flex flex-wrap items-center gap-2">
              {itemId && itemName && <Badge variant="secondary">{itemName}</Badge>}
              {c.isTest && <Badge variant="outline">تجربة</Badge>}
            </span>
            <span className="line-clamp-3 block text-[15px] font-bold leading-relaxed text-gold-ink">{c.question}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground"><Maximize2 className="size-3.5" />فتح البطاقة</span>
        </button>
      </Card>
      {open && (
        <FullScreenForm title="بطاقة تعلم يدوي" onClose={() => setOpen(false)} footer={footer} sections={sec}>
          {reason}
          {section === "guidance" ? (
            <FormSection tone="title" icon={Lightbulb} title="قاعدة تصرف">
              <p className="text-sm text-muted-foreground">هذا موقف يحتاج قاعدة تصرف — اضغط «اعتماد» لإنشاء بطاقة توجيه.</p>
            </FormSection>
          ) : (
            <>
              <FormSection tone="title" icon={Type} title="عنوان البطاقة" required filled={!!title.trim()}>
                <p className="text-xs leading-relaxed text-muted-foreground">دقة عنوان الرد أساسية لضمان الوصول إلى الرد الصحيح. اجعله معبّرًا بوضوح عن محتواه.</p>
                <TitleCombobox value={title} onChange={onTitle} options={[...(guidanceList.data?.cards ?? []).map((g) => g.title ?? ""), ...(guidanceList.data?.situations ?? []).map((x) => x.name)]} />
                {linkedCard && <div className="rounded-lg border border-tone-title/40 bg-tone-title/5 p-3 text-xs">
                  <p className="font-semibold text-foreground">تم استدعاء بطاقة موجودة</p>
                  <p className="text-muted-foreground">اعتمدها كما هي أو عدّل أي خانة؛ الاعتماد يحدّث نفس البطاقة ولا ينشئ نسخة جديدة، ثم يصيغ الذكاء الاصطناعي الرد للعميل.</p>
                </div>}
              </FormSection>
              <FormSection tone="do" icon={MessageSquareText} title="الرد" required filled={!!body.trim()}>
                <Textarea aria-label="الرد" rows={linkedCard ? 6 : 5} placeholder={c.attribute && itemName ? `اكتب ${c.attribute} لـ ${itemName}` : "اكتب الرد الصحيح"} value={body} onChange={(e) => setBody(e.target.value)} />
                <GuidanceMediaEditor scope={s} label="الرد" value={media} onChange={setMedia} onBusy={setMediaBusy} />
              </FormSection>
              <FormSection tone="scope" icon={Target} title="تسري على" required filled={!!itemIds.length || general}>
                <AppliesTo hideLabel items={(items.data ?? []).map((i) => ({ id: i.id, name: i.name }))} value={itemIds} onChange={setItemIds} general={general} onGeneral={setGeneral} />
                {section === "variant" && !linkedCard && (
                  <select aria-label="المتغير" className={`${sel} w-full`} value={variantId ?? ""} onChange={(e) => setVariantId(e.target.value || null)}>
                    <option value="">اختر المتغير…</option>
                    {(variants.data ?? []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select>
                )}
                {!linkedCard && <p className="text-xs text-muted-foreground">سيُحفظ في: {target}</p>}
              </FormSection>
              <FormSection tone="dont" icon={Ban} title="لا تفعل" optional filled={!!dontText.trim()}>
                <Textarea aria-label="لا تفعل" rows={3} placeholder="مثال: لا تقترح موعد توصيل محدد، ولا تعرض خصمًا غير معتمد، ولا تطلب صورة للمنتج" value={dontText} onChange={(e) => setDontText(e.target.value)} />
              </FormSection>
              {/* Owner-written rules saved with the card so the engine reads them with the answer.
                  Hidden on a linked card: the reuse path only writes the answer/don't/scope/media fields. */}
              {!linkedCard && (
              <FormSection tone="extra" icon={Scale} title="شروط وضوابط الاعتماد" optional filled={!!conditions.trim()}>
                <Textarea aria-label="شروط وضوابط الاعتماد" rows={3} placeholder="مثال: لا تُطبَّق قبل تأكيد الطلب، ولا تُذكّر العميل بموعد توصيل محدد" value={conditions} onChange={(e) => setConditions(e.target.value)} />
              </FormSection>
              )}
            </>
          )}
        </FullScreenForm>
      )}
    </>
  );
}

/** Optional card section: closed by default in the needs-human list so the reply stays the focus. */
export function ConflictNotesSection() {
  const s = useScope();
  const q = useQuery(knowledgeConflictsQuery(s));
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  return <div dir="rtl" className="space-y-3">
    <ConflictExample />
    {!q.data?.length && <EmptyState title="لا توجد ملاحظات تعارض" />}
    {(q.data ?? []).map((c) => <ConflictNoteCard key={c.noteId ?? c.a.id + c.b.id} c={c} />)}
  </div>;
}

/** Static illustration of a conflict note — read-only, never sent or saved. */
function ConflictExample() {
  return <Card className="space-y-4 border-dashed border-brand/40 bg-brand/5 p-4 text-sm">
    <div className="flex items-center gap-2"><Badge variant="outline">مثال توضيحي</Badge><p className="font-medium">تعارض في مدة الاسترجاع لمنتج «حذاء رياضي»</p></div>
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-1 border-s-2 border-brand/30 ps-3"><p className="font-semibold">الرد الأول</p><p>يمكن الاسترجاع خلال 14 يومًا من الاستلام.</p></div>
      <div className="space-y-1 border-s-2 border-brand/30 ps-3"><p className="font-semibold">الرد الثاني</p><p>الاسترجاع متاح خلال 7 أيام فقط بشرط عدم الاستخدام.</p></div>
    </div>
    <p className="text-xs text-muted-foreground">عند ظهور تعارض حقيقي ستجد هنا ثلاثة اختيارات: اعتماد الرد الأول، أو الثاني، أو دمجهما في رد واحد (مثال: «الاسترجاع خلال 14 يومًا بشرط عدم الاستخدام»). بعد الاختيار تتوقف الردود القديمة ويُستخدم المعتمد فقط.</p>
    <div className="flex flex-wrap gap-2 opacity-60"><Button size="sm" disabled>اعتماد الرد الأول</Button><Button size="sm" variant="secondary" disabled>اعتماد الرد الثاني</Button><Button size="sm" variant="outline" disabled>دمج الردين</Button></div>
  </Card>;
}

function ConflictNoteCard({ c }: { c: import("@/lib/learning").ConflictNote }) {
  const s = useScope();
  const resolve = useResolveKnowledgeConflict(s);
  const [a, setA] = useState(c.a.body);
  const [b, setB] = useState(c.b.body);
  const [editA, setEditA] = useState(false);
  const [editB, setEditB] = useState(false);
  const [merging, setMerging] = useState(false);
  const [merged, setMerged] = useState("");
  const canEdit = s.role === "owner" || s.role === "admin";
  const act = (choice: "a" | "b" | "merge") => resolve.mutate({ c, choice, a, b, merged }, {
    onSuccess: () => toast.success("تم اعتماد الرد وإيقاف الردود القديمة؛ أصبح متاحًا للردود القادمة"),
    onError: (e) => toast.error(e.message),
  });
  return <Card className="space-y-4 p-4 text-sm">
    <p className="font-medium">{c.reason}</p>
    <div className="grid gap-4 md:grid-cols-2">
      {([{ label: "الرد الأول", value: a, set: setA, editing: editA, toggle: setEditA }, { label: "الرد الثاني", value: b, set: setB, editing: editB, toggle: setEditB }]).map((r) => <div key={r.label} className="min-w-0 space-y-2 border-s-2 border-brand/30 ps-3">
        <div className="flex items-center justify-between"><p className="font-semibold">{r.label}</p>{canEdit && <Button type="button" size="icon" variant="ghost" title={`تعديل ${r.label}`} aria-label={`تعديل ${r.label}`} onClick={() => r.toggle(!r.editing)}><Pencil className="size-4" /></Button>}</div>
        {r.editing ? <Textarea aria-label={r.label} rows={4} value={r.value} onChange={(e) => r.set(e.target.value)} /> : <p className="whitespace-pre-wrap break-words">{r.value}</p>}
      </div>)}
    </div>
    {merging && <Field label="الرد الموحد"><Textarea rows={4} value={merged} onChange={(e) => setMerged(e.target.value)} /></Field>}
    {canEdit && <div className="flex flex-wrap gap-2">
      <Button className="h-auto whitespace-normal py-2" size="sm" disabled={resolve.isPending || !a.trim()} onClick={() => act("a")}>اعتماد الرد الأول وتهميش الثاني</Button>
      <Button className="h-auto whitespace-normal py-2" size="sm" variant="secondary" disabled={resolve.isPending || !b.trim()} onClick={() => act("b")}>اعتماد الرد الثاني وتهميش الأول</Button>
      <Button className="h-auto whitespace-normal py-2" size="sm" variant="outline" disabled={resolve.isPending || (merging && !merged.trim())} onClick={() => { if (merging) act("merge"); else { setMerged(`${a}\n${b}`); setMerging(true); } }}>{merging ? "اعتماد الرد الموحد" : "دمج الردين في رد واحد"}</Button>
    </div>}
  </Card>;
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
  const [guidanceFor, setGuidanceFor] = useState<Candidate | null>(null);
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const list = q.data ?? [];
  return (
    <div dir="rtl" className="space-y-3">
      {!list.length && <EmptyState title="لا توجد بطاقات تعلم يدوي" hint="كل الأسئلة تم الرد عليها." />}
      {list.map((c) => <CandidateCard key={c.id} c={c} onGuidance={() => setGuidanceFor(c)} />)}
      {guidanceFor && <CandidateGuidanceEditor c={guidanceFor} onClose={() => setGuidanceFor(null)} />}
    </div>
  );
}
