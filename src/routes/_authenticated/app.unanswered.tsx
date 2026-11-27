import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/app/states";
import { UnansweredList } from "@/components/app/unanswered-list";
export const Route = createFileRoute("/_authenticated/app/unanswered")({
  head: () => ({
    meta: [
      { title: "أسئلة ليس لها رد — Modrator" },
      { name: "description", content: "أسئلة العملاء التي توقف النظام عن الرد عليها" },
      { property: "og:title", content: "أسئلة ليس لها رد — Modrator" },
      { property: "og:description", content: "أسئلة العملاء التي توقف النظام عن الرد عليها" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Unanswered,
});

function Unanswered() {
  return (
    <div dir="rtl">
      <PageHeader title="أسئلة ليس لها رد" subtitle="أسئلة توقف النظام عن الرد عليها لأنه لم يعرف ماذا يقول" />
      <UnansweredList />
    </div>
  );
}
