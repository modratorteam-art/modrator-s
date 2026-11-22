import { createFileRoute } from "@tanstack/react-router";
import { NeedsHumanCards } from "@/components/app/learning-cards";
import { PageHeader } from "@/components/app/states";

const T = "التعلم اليدوي — Modrator";
const D = "الرسائل التي تحتاج ردك وبطاقة تعلم يدوي ليتعلم منها النظام";

export const Route = createFileRoute("/_authenticated/app/learning")({
  head: () => ({
    meta: [
      { title: T },
      { name: "description", content: D },
      { property: "og:title", content: T },
      { property: "og:description", content: D },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Learning,
});

function Learning() {
  return (
    <>
      <PageHeader title="التعلم اليدوي" subtitle={D} />
      <NeedsHumanCards />
    </>
  );
}
