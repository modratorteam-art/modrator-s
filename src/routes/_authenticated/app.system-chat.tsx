import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import { toast } from "sonner";
import { Bot, ImagePlus, Loader2, MessageSquarePlus, Send, Trash2, X, Sparkles, History, Search, CircleAlert } from "lucide-react";
import { useScope } from "@/lib/scope";
import { inquiryMessagesQuery, inquiryThreadsQuery, uploadInquiryImage, useAskInquiry, useDeleteInquiryThread, type InquiryMessage } from "@/lib/system-inquiry";
import { mediaUrlQuery } from "@/lib/media";
import { guidanceQuery, type CardDraft } from "@/lib/guidance";
import { catalogListQuery } from "@/lib/catalog";
import { INQUIRY_TYPE_LABEL, suggestedItemIds, type SuggestedCard } from "@/core/inquiry";
import { CardEditor } from "@/components/app/guidance-card-editor";
import { InquiryMarkdown } from "@/components/app/inquiry-markdown";
import { PageHeader, Confirm } from "@/components/app/states";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

export const Route = createFileRoute("/_authenticated/app/system-chat")({
  head: () => ({
    meta: [
      { title: "استفسارات النظام — Modrator" },
      { name: "description", content: "مساعد يشرح لك المنصة ويفحص حسابك وأرصدتك وسجلاتك ويشخّص ردود البوت ويقترح الحلول" },
      { property: "og:title", content: "استفسارات النظام — Modrator" },
      { property: "og:description", content: "مساعد يشرح لك المنصة ويفحص حسابك وأرصدتك وسجلاتك ويشخّص ردود البوت ويقترح الحلول" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SystemChatPage,
});

const STARTERS = [
  "إزاي أضيف منتج جديد بصوره وأسعاره؟",
  "اشرح لي رصيدي الحالي وآخر الخصومات جت منين",
  "ليه البوت رد على العميل بسعر غلط؟",
  "في رسائل اتبعتت وفشلت؟ إيه السبب؟",
];

function SystemChatPage() {
  const s = useScope();
  const threads = useQuery(inquiryThreadsQuery(s));
  const [threadId, setThreadId] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const del = useDeleteInquiryThread(s);

  const list = (
    <ThreadList threads={threads.data ?? []} loading={threads.isLoading} active={threadId}
      onPick={(id) => { setThreadId(id); setHistoryOpen(false); }}
      onNew={() => { setThreadId(null); setHistoryOpen(false); }}
      onDelete={(id) => del.mutate(id, { onSuccess: () => { if (id === threadId) setThreadId(null); toast.success("تم حذف المحادثة"); }, onError: (e) => toast.error(e.message) })} />
  );

  return (
    <div dir="rtl" className="flex h-[calc(100dvh-7rem)] min-h-[520px] flex-col">
      <PageHeader title="استفسارات النظام" subtitle="مساعدك لفهم المنصة وحسابك: اسأل عن أي خطوة أو رقم أو مشكلة أو رد للبوت، وهو يفحص ويشرح ويقترح — والتنفيذ دائمًا بيدك."
        action={<Button variant="outline" size="sm" className="lg:hidden" onClick={() => setHistoryOpen(true)}><History className="size-4" />السابقة</Button>} />
      <div className="flex min-h-0 flex-1 gap-4">
        <aside className="hidden w-64 shrink-0 lg:block">{list}</aside>
        <Sheet open={historyOpen} onOpenChange={setHistoryOpen}>
          <SheetContent side="right" className="w-80" dir="rtl">
            <SheetHeader><SheetTitle>المحادثات السابقة</SheetTitle></SheetHeader>
            <div className="mt-4 h-[calc(100%-4rem)]">{list}</div>
          </SheetContent>
        </Sheet>
        <ChatPanel key={threadId ?? "new"} threadId={threadId} onThread={setThreadId} />
      </div>
    </div>
  );
}

function ThreadList({ threads, loading, active, onPick, onNew, onDelete }: {
  threads: { id: string; title: string; updated_at: string }[]; loading: boolean; active: string | null;
  onPick: (id: string) => void; onNew: () => void; onDelete: (id: string) => void;
}) {
  return (
    <Card className="flex h-full flex-col gap-2 p-2">
      <Button onClick={onNew} className="w-full"><MessageSquarePlus className="size-4" />استفسار جديد</Button>
      <ScrollArea className="min-h-0 flex-1">
        {loading ? <p className="p-3 text-xs text-muted-foreground">جارٍ التحميل…</p> : !threads.length ? (
          <p className="p-3 text-xs text-muted-foreground">لا توجد محادثات سابقة بعد.</p>
        ) : (
          <ul className="space-y-1">
            {threads.map((t) => (
              <li key={t.id} className={`group flex items-center gap-1 rounded-lg ${active === t.id ? "bg-accent text-accent-foreground" : "hover:bg-muted"}`}>
                <button type="button" onClick={() => onPick(t.id)} className="min-w-0 flex-1 px-3 py-2 text-start">
                  <span className="block truncate text-sm">{t.title}</span>
                  <span className="block text-[11px] text-muted-foreground">{new Date(t.updated_at).toLocaleString("ar-EG", { dateStyle: "short", timeStyle: "short" })}</span>
                </button>
                <Confirm title="حذف هذه المحادثة؟" description="ستُحذف رسائل هذه المحادثة نهائيًا." confirmLabel="حذف" destructive onConfirm={() => onDelete(t.id)}
                  trigger={<Button variant="ghost" size="icon" aria-label="حذف المحادثة" className="size-8 shrink-0 opacity-60 group-hover:opacity-100"><Trash2 className="size-4" /></Button>} />
              </li>
            ))}
          </ul>
        )}
      </ScrollArea>
    </Card>
  );
}

function ChatPanel({ threadId, onThread }: { threadId: string | null; onThread: (id: string) => void }) {
  const s = useScope();
  const msgs = useQuery(inquiryMessagesQuery(s, threadId));
  const ask = useAskInquiry(s);
  const [text, setText] = useState("");
  const [image, setImage] = useState<{ file: File; url: string } | null>(null);
  const [pending, setPending] = useState<{ text: string; imageUrl: string | null } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [zoom, setZoom] = useState<string | null>(null);
  const [cardDraft, setCardDraft] = useState<CardDraft | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const busy = uploading || ask.isPending;

  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [msgs.data?.length, pending]);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

  function pick(file: File | null | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast.error("أرفق صورة فقط (لقطة شاشة مثلاً)"); return; }
    if (file.size > 10 * 1024 * 1024) { toast.error("حجم الصورة أكبر من 10 ميجابايت"); return; }
    setImage({ file, url: URL.createObjectURL(file) });
  }
  function onPaste(e: ClipboardEvent) {
    const f = [...e.clipboardData.items].find((i) => i.kind === "file" && i.type.startsWith("image/"))?.getAsFile();
    if (f) { e.preventDefault(); pick(f); }
  }

  async function send(q = text) {
    const body = q.trim();
    if (busy || (!body && !image)) return;
    let imagePath: string | null = null;
    const shown = image?.url ?? null;
    setPending({ text: body, imageUrl: shown });
    setText("");
    try {
      if (image) { setUploading(true); imagePath = (await uploadInquiryImage(s, image.file)).path; setImage(null); }
    } catch (e) { toast.error((e as Error).message); setPending(null); setText(body); return; } finally { setUploading(false); }
    ask.mutate({ threadId, text: body, imagePath }, {
      onSuccess: (r) => { if (r.threadId !== threadId) onThread(r.threadId); },
      onError: (e) => { toast.error(e.message); setText(body); },
      onSettled: () => setPending(null),
    });
  }

  const items = useQuery(catalogListQuery(s));
  const guidance = useQuery({ ...guidanceQuery(s), enabled: !!cardDraft });
  const canEdit = s.role === "owner" || s.role === "admin";
  function prepareCard(c: SuggestedCard) {
    setCardDraft({ title: c.title, description: c.response, dont_text: c.dont_text, item_ids: suggestedItemIds(c.applies_to, (items.data ?? []).map((i) => ({ id: i.id, name: i.name }))), status: "active", resolve_text: null });
  }

  const list = msgs.data ?? [];
  const empty = !threadId && !pending;

  return (
    <Card className="flex min-w-0 flex-1 flex-col overflow-hidden p-0">
      <ScrollArea className="min-h-0 flex-1">
        <div className="space-y-4 p-4">
          {empty && (
            <div className="mx-auto max-w-xl space-y-4 py-6 text-center">
              <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-accent text-accent-foreground"><Bot className="size-6" /></div>
              <div>
                <p className="font-semibold">أهلاً! أنا مساعدك داخل المنصة</p>
                <p className="mt-1 text-sm text-muted-foreground">أشرح لك أي خطوة، وأقرأ بيانات حسابك الفعلية (الطلبات، الأرصدة، السجلات، الردود) وأحدد سبب أي مشكلة وأقترح الحل. أنا للفحص والإرشاد فقط ولا أعدّل أي شيء في حسابك.</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {STARTERS.map((q) => <Button key={q} variant="outline" className="h-auto whitespace-normal py-2 text-start text-sm" disabled={busy} onClick={() => send(q)}>{q}</Button>)}
              </div>
              <p className="text-xs text-muted-foreground">تقدر تلصق لقطة شاشة مباشرة بـ Ctrl+V / Cmd+V.</p>
            </div>
          )}
          {threadId && msgs.isLoading && <p className="text-sm text-muted-foreground">جارٍ تحميل المحادثة…</p>}
          {list.map((m) => <MessageBubble key={m.id} m={m} onZoom={setZoom} onCard={canEdit ? prepareCard : null} />)}
          {pending && (
            <>
              <OwnerBubble text={pending.text} imageUrl={pending.imageUrl} onZoom={setZoom} />
              <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />جارٍ فحص حسابك وتجهيز الإجابة…</div>
            </>
          )}
          <div ref={endRef} />
        </div>
      </ScrollArea>

      <div className="border-t bg-card p-3">
        {image && (
          <div className="mb-2 flex items-center gap-2">
            <button type="button" onClick={() => setZoom(image.url)} className="relative size-16 overflow-hidden rounded-lg border bg-muted" aria-label="تكبير الصورة">
              <img src={image.url} alt="الصورة المرفقة" className="size-full object-cover" />
            </button>
            <Button variant="ghost" size="sm" onClick={() => setImage(null)}><X className="size-4" />إزالة الصورة</Button>
          </div>
        )}
        <div className="flex items-end gap-2">
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ""; }} />
          <Button variant="outline" size="icon" aria-label="إرفاق صورة" disabled={busy} onClick={() => fileRef.current?.click()}><ImagePlus className="size-5" /></Button>
          <Textarea aria-label="اكتب استفسارك" rows={1} value={text} onChange={(e) => setText(e.target.value)} onPaste={onPaste}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
            placeholder="اكتب سؤالك أو الصق لقطة شاشة…" className="max-h-40 min-h-10 flex-1 resize-none" />
          <Button size="icon" aria-label="إرسال" disabled={busy || (!text.trim() && !image)} onClick={() => send()}>
            {busy ? <Loader2 className="size-5 animate-spin" /> : <Send className="size-5 -scale-x-100" />}
          </Button>
        </div>
      </div>

      <Dialog open={!!zoom} onOpenChange={(o) => !o && setZoom(null)}>
        <DialogContent className="max-w-4xl p-2">
          <DialogTitle className="sr-only">معاينة الصورة</DialogTitle>
          {zoom && <img src={zoom} alt="معاينة الصورة" className="max-h-[80vh] w-full rounded-lg object-contain" />}
        </DialogContent>
      </Dialog>

      {cardDraft && guidance.data && (
        <CardEditor draft={cardDraft} situations={guidance.data.situations} items={(items.data ?? []).map((i) => ({ id: i.id, name: i.name }))} cards={guidance.data.cards}
          onClose={() => setCardDraft(null)}
          context={<p className="rounded-lg bg-accent p-3 text-sm text-accent-foreground">جهّز المساعد هذه البطاقة من التشخيص. راجعها وعدّلها، وحدد «تسري على»، ثم احفظها بنفسك — لن تُحفظ إلا بضغطك على «حفظ البطاقة».</p>} />
      )}
    </Card>
  );
}

function OwnerBubble({ text, imageUrl, onZoom }: { text: string; imageUrl: string | null; onZoom: (u: string) => void }) {
  return (
    <div className="flex justify-start">
      <div className="max-w-[85%] space-y-2 rounded-2xl rounded-ss-sm bg-primary px-4 py-2.5 text-primary-foreground">
        {imageUrl && <button type="button" onClick={() => onZoom(imageUrl)} aria-label="تكبير الصورة"><img src={imageUrl} alt="لقطة شاشة مرفقة" className="max-h-52 rounded-lg object-contain" /></button>}
        {text && <p className="whitespace-pre-wrap text-sm leading-7">{text}</p>}
      </div>
    </div>
  );
}

function StoredImage({ path, onZoom }: { path: string; onZoom: (u: string) => void }) {
  const url = useQuery(mediaUrlQuery(path));
  if (!url.data) return <div className="h-32 w-48 animate-pulse rounded-lg bg-primary-foreground/20" />;
  return <button type="button" onClick={() => onZoom(url.data)} aria-label="تكبير الصورة"><img src={url.data} alt="لقطة شاشة مرفقة" className="max-h-52 rounded-lg object-contain" /></button>;
}

function MessageBubble({ m, onZoom, onCard }: { m: InquiryMessage; onZoom: (u: string) => void; onCard: ((c: SuggestedCard) => void) | null }) {
  if (m.role === "owner") {
    return (
      <div className="flex justify-start">
        <div className="max-w-[85%] space-y-2 rounded-2xl rounded-ss-sm bg-primary px-4 py-2.5 text-primary-foreground">
          {m.image_url && <StoredImage path={m.image_url} onZoom={onZoom} />}
          {m.text && <p className="whitespace-pre-wrap text-sm leading-7">{m.text}</p>}
        </div>
      </div>
    );
  }
  const d = m.diagnosis;
  return (
    <div className="flex justify-end">
      <div className="w-full max-w-[92%] space-y-3 rounded-2xl rounded-se-sm border bg-background px-4 py-3">
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><Bot className="size-4" />المساعد{d?.inquiry_type && <Badge variant="secondary">{INQUIRY_TYPE_LABEL[d.inquiry_type]}</Badge>}</div>
        <InquiryMarkdown text={m.text} />
        {d && (d.root_cause || d.source_found || d.checked.length > 0 || d.missing.length > 0) && (
          <div className="space-y-1.5 rounded-xl bg-muted p-3 text-xs">
            {d.root_cause && <p className="flex gap-1.5"><CircleAlert className="mt-0.5 size-3.5 shrink-0" /><span><b>السبب:</b> {d.root_cause}</span></p>}
            {d.source_found && <p className="flex gap-1.5"><Search className="mt-0.5 size-3.5 shrink-0" /><span><b>المصدر:</b> {d.source_found}</span></p>}
            {d.checked.length > 0 && <p className="text-muted-foreground"><b>ما تم فحصه:</b> {d.checked.join("، ")}</p>}
            {d.missing.length > 0 && <p className="text-muted-foreground"><b>بيانات ناقصة:</b> {d.missing.join("، ")}</p>}
          </div>
        )}
        {d?.suggested_card && (
          <div className="space-y-2 rounded-xl border border-tone-do/40 bg-tone-do/5 p-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="size-4 text-tone-do" />بطاقة توجيه مقترحة</p>
            <div className="space-y-1 text-xs">
              <p><b>العنوان:</b> {d.suggested_card.title}</p>
              <p className="whitespace-pre-wrap"><b>الرد:</b> {d.suggested_card.response}</p>
              {d.suggested_card.dont_text && <p className="whitespace-pre-wrap"><b>لا تفعل:</b> {d.suggested_card.dont_text}</p>}
              <p><b>تسري على:</b> {/^all$/i.test(d.suggested_card.applies_to) ? "عام" : d.suggested_card.applies_to}</p>
            </div>
            {onCard
              ? <Button size="sm" className="h-auto whitespace-normal py-2" onClick={() => onCard(d.suggested_card!)}>إنشاء بطاقة التوجيه المقترحة الآن بنقرة واحدة</Button>
              : <p className="text-xs text-muted-foreground">إنشاء البطاقات متاح للمالك والمدير فقط.</p>}
          </div>
        )}
      </div>
    </div>
  );
}
