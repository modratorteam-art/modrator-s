import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowRight, Bot, BotOff, Lock, PanelLeft, ShoppingBag, Unlock } from "lucide-react";
import { useScope } from "@/lib/scope";
import { conversationQuery, useAddNote, useManualReply, useUpdateConversation } from "@/lib/crm";
import { useCreateOrderFromConversation } from "@/lib/conversation-order";
import { useSendDraft } from "@/lib/integrations";
import { SYSTEMS } from "@/lib/systems";
import { CHANNEL, CONV_STATUS, fmtDate, fmtMoney, ORDER_STATUS } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { ChatScreen, Composer, MessageMedia } from "@/components/app/chat";
import { LoadingState, ErrorState, EmptyState, Confirm } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/conversations/$id")({
  head: () => ({
    meta: [
      { title: "تفاصيل المحادثة — Modrator" },
      { name: "description", content: "رسائل المحادثة وحالتها" },
      { property: "og:title", content: "تفاصيل المحادثة — Modrator" },
      { property: "og:description", content: "رسائل المحادثة وحالتها" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ConversationPage,
});

const EVENT: Record<string, string> = {
  status_changed: "تغيير الحالة",
};

type DuplicateOrder = {
  reference: string | null;
  status: string;
  total: number | null;
  currency: string | null;
  createdAt: string;
  matchReason: "conversation" | "customer" | "phone";
};

function ConversationPage() {
  const { id } = Route.useParams();
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery({ ...conversationQuery(s, id), refetchInterval: 5000 });
  const update = useUpdateConversation(s, id);
  const manual = useManualReply(s, id);
  const sendDraft = useSendDraft(s);
  const addNote = useAddNote(s, id);
  const canCreateOrder = s.role === "owner" || s.role === "admin";
  const createOrder = useCreateOrderFromConversation(s, id);
  const [note, setNote] = useState("");
  const [details, setDetails] = useState(false);
  const [duplicateOrder, setDuplicateOrder] = useState<DuplicateOrder | null>(null);

  if (isLoading) return <div className="fixed inset-0 bg-background p-4"><LoadingState /></div>;
  if (error || !data) return <div className="fixed inset-0 bg-background p-4"><ErrorState error={error} onRetry={() => refetch()} /></div>;
  const c = data.conversation;
  if (!c) return <div className="fixed inset-0 bg-background p-4"><EmptyState title="المحادثة غير موجودة في هذا النظام" action={<Link to="/app/conversations" className="text-link">العودة للمحادثات</Link>} /></div>;

  const run = (v: Parameters<typeof update.mutate>[0], msg: string) =>
    update.mutate(v, { onSuccess: () => toast.success(msg), onError: (e) => toast.error(`فشل الحفظ: ${e.message}`) });
  const submitOrder = (allowDuplicate: boolean) =>
    createOrder.mutate({ allowDuplicate }, {
      onSuccess: (result) => {
        if (result?.status === "created") {
          setDuplicateOrder(null);
          toast.success(result.summaryMessage);
          if (result.replyWarning) toast.warning(result.replyWarning);
          void refetch();
        } else if (result?.status === "duplicate_found") {
          setDuplicateOrder(result.existingOrder);
        }
      },
      onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
    });
  const messages = data.messages ?? [];

  return (
    <ChatScreen
      scrollKey={messages.length}
      header={
        <>
          <Link to="/app/conversations" aria-label="رجوع" className="rounded-md p-1"><ArrowRight className="size-5" /></Link>
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">{c.customers?.name ?? "عميل غير معروف"}</p>
            <p className="truncate text-xs text-muted-foreground">{CHANNEL[c.channel]} · {CONV_STATUS[c.status]}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canCreateOrder && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 gap-1 border-brand/50 bg-brand/10 px-2 text-xs font-semibold text-brand whitespace-nowrap hover:bg-brand/20 hover:text-brand"
                aria-label="إنشاء طلب"
                title="إنشاء طلب من هذه المحادثة"
                disabled={createOrder.isPending}
                onClick={() => submitOrder(false)}
              >
                <ShoppingBag className="size-3.5" />
                <span className="hidden sm:inline">
                  {createOrder.isPending ? "جاري الإنشاء..." : "إنشاء طلب"}
                </span>
              </Button>
            )}
            <Button
              size="sm"
              variant={c.status === "closed" ? "default" : "outline"}
              className="h-8 gap-1 px-2.5 text-xs whitespace-nowrap"
              aria-label={c.status === "closed" ? "فتح المحادثة" : "إغلاق المحادثة"}
              disabled={update.isPending}
              onClick={() =>
                c.status === "closed"
                  ? run({ status: "open" }, "تم فتح المحادثة")
                  : run({ status: "closed" }, "تم إغلاق المحادثة")
              }
            >
              {c.status === "closed" ? <Unlock className="size-3.5" /> : <Lock className="size-3.5" />}
              {c.status === "closed" ? "فتح" : "إغلاق"}
            </Button>
            <Button
              size="sm"
              variant={c.status === "open" ? "outline" : "secondary"}
              className="h-8 gap-1 px-2.5 text-xs whitespace-nowrap"
              aria-label={
                c.status === "open"
                  ? "إيقاف الرد الآلي"
                  : c.status === "needs_human"
                    ? "تفعيل الرد الآلي"
                    : "المحادثة مغلقة"
              }
              title={c.status === "closed" ? "افتح المحادثة أولاً لتفعيل الرد الآلي" : undefined}
              disabled={update.isPending || c.status === "closed"}
              onClick={() =>
                c.status === "open"
                  ? run({ status: "needs_human" }, "تم إيقاف الرد الآلي وتحويل المحادثة للموظف")
                  : run({ status: "open" }, "تم تفعيل الرد الآلي للذكاء الاصطناعي")
              }
            >
              {c.status === "open" ? <Bot className="size-3.5" /> : <BotOff className="size-3.5" />}
              <span className="hidden sm:inline">
                الرد الآلي:{" "}
                {c.status === "open" ? "مفعّل" : c.status === "needs_human" ? "معطّل" : "مغلق"}
              </span>
              <span className="sm:hidden">
                {c.status === "open" ? "آلي" : c.status === "needs_human" ? "موظف" : "مغلق"}
              </span>
            </Button>
          </div>
          <Button size="icon" variant="ghost" aria-label="تفاصيل المحادثة" onClick={() => setDetails(true)}><PanelLeft /></Button>
        </>
      }
      composer={
        <Composer workspaceId={s.workspaceId} conversationId={c.id} busy={manual.isPending || sendDraft.isPending} placeholder="اكتب ردًا للعميل…"
          onSend={async (body, attachments) => {
            const r = await manual.mutateAsync({ body, attachments });
            const out = await sendDraft.mutateAsync(r.draftId) as { status?: string; error?: string | null } | undefined;
            if (out?.status && !["accepted", "sent"].includes(out.status)) toast.warning(`لم يُرسل الرد: ${out.error ?? out.status}`);
          }} />
      }
    >
      {messages.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">لا توجد رسائل.</p> : messages.map((m) => (
        <div key={m.id} className={`max-w-[85%] rounded-xl p-3 text-sm ${
          m.direction === "inbound" ? "self-start bg-muted" : m.direction === "note" ? "self-center border border-dashed bg-accent/40" : "self-end bg-brand/10"
        }`}>
          {m.direction === "note" && <p className="mb-1 text-xs font-semibold">ملاحظة داخلية</p>}
          <MessageMedia value={m.attachments} />
          {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
          <p className="mt-1 text-xs text-muted-foreground">{fmtDate(m.created_at)}</p>
        </div>
      ))}

      <Sheet open={details} onOpenChange={setDetails}>
        <SheetContent side="left" className="w-full space-y-4 overflow-y-auto sm:max-w-md" dir="rtl">
          <SheetHeader><SheetTitle>تفاصيل المحادثة</SheetTitle></SheetHeader>
          <Card className="space-y-2 p-4 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-bold">{c.customers?.name ?? "عميل غير معروف"}</h2>
              <Badge variant={c.status === "needs_human" ? "destructive" : "secondary"}>{CONV_STATUS[c.status]}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">{c.subject ?? "بدون موضوع"} · {CHANNEL[c.channel]}</p>
            {c.customers && <Link to="/app/customers/$id" params={{ id: c.customers.id }} className="text-sm text-link">ملف العميل</Link>}
            <div className="flex flex-wrap gap-2 pt-2">
              {c.status !== "open" && <Button size="sm" variant="outline" disabled={update.isPending} onClick={() => run({ status: "open" }, "تم فتح المحادثة")}>فتح</Button>}
              {c.status !== "closed" && (
                <Confirm trigger={<Button size="sm" variant="outline">إغلاق</Button>} title="إغلاق المحادثة؟" onConfirm={() => run({ status: "closed" }, "تم إغلاق المحادثة")} />
              )}
            </div>
          </Card>
          <Card className="space-y-2 p-4 shadow-sm">
            <h2 className="font-semibold">ملاحظة داخلية</h2>
            <Textarea placeholder="ملاحظة داخلية (لا تُرسل للعميل)" value={note} onChange={(e) => setNote(e.target.value)} />
            <Button size="sm" disabled={!note.trim() || addNote.isPending}
              onClick={() => addNote.mutate(note.trim(), {
                onSuccess: () => { setNote(""); toast.success("تم حفظ الملاحظة"); },
                onError: (e) => toast.error(`فشل الحفظ: ${e.message}`),
              })}>حفظ ملاحظة</Button>
          </Card>
          <Card className="space-y-2 p-4 shadow-sm">
            <h2 className="font-semibold">سجل التغييرات</h2>
            {(data.events ?? []).length === 0 ? <p className="text-sm text-muted-foreground">لا توجد تغييرات مسجلة.</p> :
              (data.events ?? []).map((e) => (
                <p key={e.id} className="text-sm"><span className="text-muted-foreground">{fmtDate(e.created_at)}</span> — {EVENT[e.event] ?? e.event}</p>
              ))}
          </Card>
        </SheetContent>
      </Sheet>
      <Dialog open={duplicateOrder !== null} onOpenChange={(open) => { if (!open) setDuplicateOrder(null); }}>
        <DialogContent dir="rtl">
          <DialogHeader><DialogTitle>يوجد طلب سابق</DialogTitle></DialogHeader>
          {duplicateOrder && (
            <div className="space-y-2 text-sm">
              <p><span className="text-muted-foreground">المرجع:</span> {duplicateOrder.reference ?? "—"}</p>
              <p><span className="text-muted-foreground">الحالة:</span> {ORDER_STATUS[duplicateOrder.status] ?? duplicateOrder.status}</p>
              <p><span className="text-muted-foreground">الإجمالي:</span> {fmtMoney(duplicateOrder.total, duplicateOrder.currency ?? undefined)}</p>
              <p><span className="text-muted-foreground">التاريخ:</span> {fmtDate(duplicateOrder.createdAt)}</p>
              <p><span className="text-muted-foreground">سبب التطابق:</span> {
                duplicateOrder.matchReason === "conversation" ? "نفس المحادثة" :
                  duplicateOrder.matchReason === "customer" ? "نفس العميل" : "نفس رقم الهاتف"
              }</p>
            </div>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDuplicateOrder(null)}>إلغاء</Button>
            <Button type="button" disabled={createOrder.isPending} onClick={() => submitOrder(true)}>
              إنشاء طلب جديد رغم ذلك
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ChatScreen>
  );
}
