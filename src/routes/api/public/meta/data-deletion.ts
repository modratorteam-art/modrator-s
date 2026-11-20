import { createFileRoute } from "@tanstack/react-router";
import { handlePrivacyCallback } from "@/lib/meta-privacy";

// Meta "Data Deletion Request URL": deletes stored authorization data, returns { url, confirmation_code }.
export const Route = createFileRoute("/api/public/meta/data-deletion")({
  server: { handlers: { POST: ({ request }) => handlePrivacyCallback(request, "deletion") } },
});
