import { useCustomFields } from "@/components/app/dynamic-fields";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ActiveSwitch } from "@/components/app/active-switch";
import { useScope } from "@/lib/scope";
import { customersQuery, useSaveCustomer } from "@/lib/crm";
import { useCustomerConversationSearch } from "@/lib/customer-conversation-order";
import { CHANNEL, RECORD_STATUS } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { FieldsTemplateButton } from "@/components/app/dynamic-fields";
import { LoadingState, ErrorState, EmptyState, PageHeader, Field } from "@/components/app/states";

export const Route = createFileRoute("/_authenticated/app/customers/")({
  head: () => ({
    meta: [
      { title: "العملاء — Modrator" },
      { name: "description", content: "قائمة العملاء وبياناتهم" },
      { property: "og:title", content: "العملاء — Modrator" },
      { property: "og:description", content: "قائمة العملاء وبياناتهم" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Customers,
});

function Customers() {
  const s = useScope();
  const { data, isLoading, error, refetch } = useQuery(customersQuery(s));
  const [q, setQ] = useState("");
  const [f, setF] = useState<"active" | "archived" | "all">("active");
  const searchQuery = useCustomerConversationSearch(s, q);
  const trimmedQ = q.trim().toLowerCase();
  const customerIds = new Set(searchQuery.data?.customerIds ?? []);
  const matchedByMessageIds = new Set(searchQuery.data?.matchedByMessageIds ?? []);
  const list = (data ?? []).filter((c) => {
    if (f !== "all" && c.status !== f) return false;
    if (!trimmedQ) return true;
    const localMatch = `${c.name} ${c.phone ?? ""} ${c.email ?? ""}`
      .toLowerCase()
      .includes(trimmedQ);
    return localMatch || customerIds.has(c.id);
  });
  return (
    <>
      <PageHeader
        title="العملاء"
        action={
          <div className="flex gap-2">
            <FieldsTemplateButton scope="customer" />
            <AddCustomer />
          </div>
        }
      />
      <div className="mb-4 space-y-2">
        <Input
          placeholder="بحث بالاسم أو الهاتف أو البريد أو أي كلمة داخل المحادثة"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {trimmedQ && searchQuery.isLoading && (
          <p className="text-sm text-muted-foreground">جاري البحث داخل المحادثات...</p>
        )}
        <div className="flex gap-1">
          {(["active", "archived", "all"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setF(k)}
              className={`rounded-full border px-3 py-1 text-xs ${f === k ? "border-brand bg-brand/10 text-brand" : "text-muted-foreground"}`}
            >
              {k === "all" ? "الكل" : RECORD_STATUS[k]}
            </button>
          ))}
        </div>
      </div>
      {isLoading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title="لا يوجد عملاء" hint="أضف عميلًا يدويًا أو انتظر ربط القنوات." />
      ) : (
        <div className="space-y-2">
          {list.map((c) => (
            <Link key={c.id} to="/app/customers/$id" params={{ id: c.id }}>
              <Card className="flex items-center justify-between gap-3 p-4 shadow-sm hover:bg-muted/50">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-semibold">{c.name}</p>
                    {trimmedQ && matchedByMessageIds.has(c.id) && (
                      <Badge variant="secondary" className="text-xs font-normal">
                        تطابق في المحادثة
                      </Badge>
                    )}
                  </div>
                  <p className="truncate text-sm text-muted-foreground" dir="ltr">
                    {c.phone ?? c.email ?? "—"}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-1">
                  {[...new Set(c.customer_channels.map((x) => x.channel))].map((ch) => (
                    <Badge key={ch} variant="outline">
                      {CHANNEL[ch]}
                    </Badge>
                  ))}
                  <ActiveSwitch
                    scope={s}
                    source="customers"
                    id={c.id}
                    active={c.status === "active"}
                  />
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </>
  );
}

function AddCustomer() {
  const s = useScope();
  const save = useSaveCustomer(s);
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ name: "", phone: "", email: "" });
  const cf = useCustomFields("customer");
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">إضافة عميل</Button>
      </DialogTrigger>
      <DialogContent dir="rtl">
        <DialogHeader>
          <DialogTitle>عميل جديد</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(
              { input: { name: v.name.trim(), phone: v.phone || null, email: v.email || null } },
              {
                onSuccess: async (row) => {
                  try {
                    if (row) await cf.persist(row.id);
                  } catch (er) {
                    toast.error(`فشل حفظ الخانات: ${(er as Error).message}`);
                    return;
                  }
                  toast.success("تمت إضافة العميل");
                  setOpen(false);
                  setV({ name: "", phone: "", email: "" });
                },
                onError: (er) => toast.error(`فشل الحفظ: ${er.message}`),
              },
            );
          }}
        >
          <Field label="الاسم">
            <Input required value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} />
          </Field>
          <Field label="الهاتف">
            <Input
              dir="ltr"
              value={v.phone}
              onChange={(e) => setV({ ...v, phone: e.target.value })}
            />
          </Field>
          <Field label="البريد">
            <Input
              dir="ltr"
              type="email"
              value={v.email}
              onChange={(e) => setV({ ...v, email: e.target.value })}
            />
          </Field>
          {cf.inputs}
          <Button
            type="submit"
            className="w-full"
            disabled={save.isPending || cf.busy || !v.name.trim()}
          >
            حفظ
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
