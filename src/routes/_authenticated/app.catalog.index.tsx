import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ActiveSwitch } from "@/components/app/active-switch";
import { useScope } from "@/lib/scope";
import { catalogListQuery } from "@/lib/catalog";
import { SYSTEMS } from "@/lib/systems";
import { ITEM_STATUS, fmtMoney } from "@/lib/format";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingState, ErrorState, EmptyState, PageHeader } from "@/components/app/states";
import { FieldsTemplateButton } from "@/components/app/dynamic-fields";
import { ItemFormDialog } from "@/components/app/item-form";
import { CatalogImage } from "@/components/app/catalog-image";
import { itemImages } from "@/core/catalog-image";

/** Base price, or each priced option (e.g. جملة / بالقطعة) when the price lives in the options. */
function listPrice(i: { price: number | null; currency: string; item_variants?: { name: string; price: number | null; status: string | null }[] | null }) {
  if (i.price != null) return fmtMoney(i.price, i.currency);
  const opts = (i.item_variants ?? []).filter((v) => v.price != null && (v.status ?? "active") === "active");
  return opts.length ? opts.map((v) => `${v.name}: ${fmtMoney(v.price, i.currency)}`).join(" · ") : "—";
}

export const Route = createFileRoute("/_authenticated/app/catalog/")({
  head: () => ({
    meta: [
      { title: "المنتجات والخدمات — Modrator" },
      { name: "description", content: "إدارة قائمة المنتجات أو الخدمات" },
      { property: "og:title", content: "المنتجات والخدمات — Modrator" },
      { property: "og:description", content: "إدارة قائمة المنتجات أو الخدمات" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Catalog,
});

const FILTERS = ["active", "draft", "archived", "all"] as const;

function Catalog() {
  const s = useScope();
  const t = SYSTEMS[s.system].terms;
  const isShop = s.system === "ecommerce";
  const { data, isLoading, error, refetch } = useQuery(catalogListQuery(s));
  const [q, setQ] = useState("");
  const [f, setF] = useState<(typeof FILTERS)[number]>("all");
  const list = (data ?? []).filter(
    (i) => (f === "all" ? i.status !== "archived" : i.status === f) &&
      (!q || `${i.name} ${i.summary ?? ""}`.toLowerCase().includes(q.toLowerCase())),
  );
  const add = <ItemFormDialog trigger={<Button size="sm">إضافة {t.item}</Button>} />;
  return (
    <>
      <PageHeader title={t.items} action={<div className="flex gap-2"><FieldsTemplateButton scope="item" />{add}</div>} />
      <div className="mb-4 space-y-2">
        <Input placeholder={`بحث في ${t.items}`} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="flex gap-1">
          {FILTERS.map((k) => (
            <button key={k} onClick={() => setF(k)}
              className={`rounded-full border px-3 py-1 text-xs ${f === k ? "border-brand bg-brand/10 text-brand" : "text-muted-foreground"}`}>
              {k === "all" ? "غير المؤرشفة" : ITEM_STATUS[k]}
            </button>
          ))}
        </div>
      </div>
      {isLoading ? <LoadingState /> : error ? <ErrorState error={error} onRetry={() => refetch()} /> : list.length === 0 ? (
        <EmptyState title={`لا توجد ${t.items}`} hint={`ابدأ بإضافة أول ${t.item}.`} action={add} />
      ) : (
        <div className="space-y-2">
          {list.map((i) => (
            <Card key={i.id} className="flex items-center gap-3 p-3 shadow-sm">
              {isShop && <CatalogImage value={itemImages(i)[0]} alt={i.name} className="h-14 w-14 shrink-0" />}
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{i.name}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {isShop ? listPrice(i) : (i.summary ?? "—")}
                </p>
                <Badge variant={i.status === "active" ? "default" : "secondary"} className="mt-1">{ITEM_STATUS[i.status]}</Badge>
              </div>
              {i.status !== "archived" && <ActiveSwitch scope={s} source="catalog_items" id={i.id} active={i.status === "active"} />}
              <Button asChild size="sm" variant="outline">
                <Link to="/app/catalog/$id" params={{ id: i.id }}>التفاصيل</Link>
              </Button>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
