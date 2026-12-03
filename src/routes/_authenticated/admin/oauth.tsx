import { createFileRoute, redirect } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { ShieldCheck, Link2, ServerCog } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getOAuthAdminOverviewFn } from "@/lib/oauth/admin.functions";

const overviewQuery = queryOptions({
  queryKey: ["oauth-admin-overview"],
  queryFn: () => getOAuthAdminOverviewFn(),
});

export const Route = createFileRoute("/_authenticated/admin/oauth")({
  head: () => ({
    meta: [
      { title: "إدارة OAuth | Modrator" },
      { name: "description", content: "تشخيص وإدارة عملاء OAuth في Modrator." },
    ],
  }),
  beforeLoad: () => {
    throw redirect({ to: "/settings/oauth" });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(overviewQuery),
  component: OAuthAdminPage,
});

function OAuthAdminPage() {
  const { data } = useSuspenseQuery(overviewQuery);
  return (
    <div className="space-y-6" dir="rtl">
      <header>
        <h1 className="text-2xl font-bold">إدارة OAuth</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          تشخيص التسجيلات والمسارات العامة دون عرض أسرار العملاء أو الرموز.
        </p>
      </header>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ServerCog className="h-4 w-4" />
              Issuer
            </CardTitle>
          </CardHeader>
          <CardContent className="break-all text-sm">{data.issuer ?? "غير مضبوط"}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Link2 className="h-4 w-4" />
              Metadata
            </CardTitle>
          </CardHeader>
          <CardContent className="break-all text-sm">{data.metadataUrl ?? "غير متاح"}</CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <ShieldCheck className="h-4 w-4" />
              تشفير runtime
            </CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            {data.encryptionConfigured ? "مضبوط" : "غير مضبوط — الأسرار لا تُخزّن قابلة للفك"}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>العملاء المُدارون ({data.clients.length})</CardTitle>
        </CardHeader>
        <CardContent>
          {data.clients.length === 0 ? (
            <p className="text-sm text-muted-foreground">لا يوجد عملاء مُدارون.</p>
          ) : (
            <div className="space-y-3">
              {data.clients.map((client) => (
                <div key={client.id} className="rounded-lg border p-3 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{client.name}</strong>
                    <span className={client.isActive ? "text-primary" : "text-destructive"}>
                      {client.isActive ? "نشط" : "معطل"}
                    </span>
                  </div>
                  <p className="mt-1 break-all text-muted-foreground">
                    client_id: {client.clientId}
                  </p>
                  <p className="mt-1 text-muted-foreground">
                    {client.isPublic ? "Public client" : "Confidential client"} ·{" "}
                    {client.redirectUris.length} redirect URI · {client.allowedScopes.length} scopes
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
