import { BRAND } from "@/lib/brand";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Modrator — إدارة محادثات العملاء بالذكاء الاصطناعي" },
      { name: "description", content: "Modrator يدير محادثات عملائك على Messenger وWhatsApp للخدمات والمتاجر." },
      { property: "og:title", content: "Modrator — إدارة محادثات العملاء بالذكاء الاصطناعي" },
      { property: "og:description", content: "Modrator يدير محادثات عملائك على Messenger وWhatsApp للخدمات والمتاجر." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return (
    <main className="flex min-h-screen flex-col bg-background">
      <section className="bg-brand-gradient brand-wave brand-curves flex flex-1 flex-col items-center justify-center px-6 pb-24 pt-16 text-center">
        <img src={BRAND.icon} alt="" className="mb-4 h-24 w-24 drop-shadow-lg" />
        <h1 className="text-5xl font-extrabold text-on-brand">Modrator</h1>
        <p className="mt-4 max-w-md text-lg text-on-brand-muted">
          إدارة محادثات عملائك بالذكاء الاصطناعي — للخدمات والمتاجر الإلكترونية.
        </p>
        <Button asChild className="mt-8" size="lg">
          <Link to="/app">ابدأ الآن</Link>
        </Button>
      </section>
    </main>
  );
}
