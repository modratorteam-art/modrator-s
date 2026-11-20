import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/states";
import { ConnectionHealthSections } from "@/components/app/integrations-panel";

export const Route = createFileRoute("/_authenticated/app/health")({
  head: () => ({
    meta: [
      { title: "سلامة الربط والإرسال — Modrator" },
      { name: "description", content: "ربط القنوات وفحص سلامة الاتصال والإرسال وحل التعارضات" },
      { property: "og:title", content: "سلامة الربط والإرسال — Modrator" },
      { property: "og:description", content: "ربط القنوات وفحص سلامة الاتصال والإرسال وحل التعارضات" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HealthPage,
});

function HealthPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="سلامة الربط والإرسال" />
      <ConnectionHealthSections />
    </div>
  );
}
