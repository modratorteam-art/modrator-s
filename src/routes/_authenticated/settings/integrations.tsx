import { createFileRoute } from "@tanstack/react-router";
import { AppLayout } from "../app";
import { OAuthClientPanel, oauthIntegrationsQueryOptions } from "@/components/oauth-client-panel";

export const Route = createFileRoute("/_authenticated/settings/integrations")({
  head: () => ({
    meta: [
      { title: "التكاملات | Modrator" },
      {
        name: "description",
        content: "اربط حسابك في Modrator مع التطبيقات المعتمدة بسهولة وأمان.",
      },
      { property: "og:title", content: "التكاملات | Modrator" },
      {
        property: "og:description",
        content: "اربط حسابك في Modrator مع التطبيقات المعتمدة بسهولة وأمان.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(oauthIntegrationsQueryOptions),
  component: IntegrationsPage,
});

function IntegrationsPage() {
  return (
    <AppLayout>
      <div className="mx-auto max-w-3xl space-y-6" dir="rtl">
        <OAuthClientPanel
          title="التكاملات"
          subtitle="اربط حسابك في Modrator بالتطبيقات المعتمدة أو افصلها بشكل آمن."
        />
      </div>
    </AppLayout>
  );
}
