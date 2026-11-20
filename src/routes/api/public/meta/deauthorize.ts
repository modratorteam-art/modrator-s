import { createFileRoute } from "@tanstack/react-router";
import { handlePrivacyCallback } from "@/lib/meta-privacy";

// Meta "Deauthorize callback URL": the user removed our app → tokens deleted, connections marked disconnected.
export const Route = createFileRoute("/api/public/meta/deauthorize")({
  server: { handlers: { POST: ({ request }) => handlePrivacyCallback(request, "deauthorize") } },
});
