import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useScope } from "@/lib/scope";
import { conversationsQuery } from "@/lib/crm";
import { useConversationContentSearch } from "@/lib/conversation-order";
import { CHANNEL, CONV_STATUS, fmtDate } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingState, ErrorState, EmptyState, PageHeader } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/conversations/")({
  head: () => ({
    meta: [
      { title: "المحادثات — Modrator" },
      { name: "description", content: "إدارة محادثات العملاء" },
      { property: "og:title", content: "المحادثات — Modrator" },
      { property: "og:description", content: "إدارة محادثات العملاء" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Conversations,
});

const FILTERS = ["open", "all", "needs_human", "closed"] as const;

function Conversations() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(conversationsQuery(s));
  const [q, setQ] = useState("");
  const [f, setF] = useState<(typeof FILTERS)[number]>("open");
  const trimmedQ = q.trim();
  const searchQuery = useConversationContentSearch(s, q);
  const matchedByMessageIds = new Set(searchQuery.data?.matchedByMessageIds ?? []);
  const list = (data ?? []).filter(
    (c) =>
      (f === "all" || c.status === f) &&
      (!trimmedQ ||
        `${c.subject ?? ""} ${c.customers?.name ?? ""}`.toLowerCase().includes(trimmedQ.toLowerCase()) ||
        searchQuery.data?.conversationIds.includes(c.id)),
  );
  return (
    <>
      <PageHeader title="المحادثات" />
      <div className="mb-4 space-y-2">
        <Input placeholder="بحث باسم العميل أو الهاتف أو الموضوع أو أي كلمة داخل المحادثة" value={q} onChange={(e) => setQ(e.target.value)} />
        {trimmedQ && searchQuery.isLoading && <p className="text-sm text-muted-foreground">جاري البحث داخل المحادثات...</p>}
        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-2 [scrollbar-width:thin] touch-pan-x">
          {FILTERS.map((k) => (
            <Button type="button" size="sm" variant="outline" key={k} onClick={() => setF(k)}
              className={`h-11 shrink-0 snap-start rounded-full border-2 px-5 text-sm font-semibold ${f === k ? "border-brand bg-brand/15 text-brand" : "text-foreground/80"}`}>
              {k === "all" ? "الكل" : CONV_STATUS[k]}
            </Button>
          ))}
        </div>
      </div>
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : list.length === 0 ? (
        <EmptyState title="لا توجد محادثات" hint="ستظهر المحادثات هنا بعد ربط القنوات في المرحلة الرابعة." />
      ) : (
        <div className="space-y-2">
          {list.map((c) => (
            <Link key={c.id} to="/app/conversations/$id" params={{ id: c.id }}>
              <Card className="flex items-center justify-between gap-3 p-4 shadow-sm hover:bg-muted/50">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{c.customers?.name ?? "عميل غير معروف"}</p>
                    {trimmedQ && matchedByMessageIds.has(c.id) && <Badge variant="secondary" className="text-xs font-normal">تطابق في المحادثة</Badge>}
                  </div>
                  <p className="truncate text-sm text-muted-foreground">{c.subject ?? "بدون موضوع"} · {CHANNEL[c.channel]}</p>
                  <p className="text-xs text-muted-foreground">{fmtDate(c.last_message_at)}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <Badge variant={c.status === "needs_human" ? "destructive" : "secondary"}>{CONV_STATUS[c.status]}</Badge>
                  {c.unread_count > 0 && <Badge>{c.unread_count} جديدة</Badge>}
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}
