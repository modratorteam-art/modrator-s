import { createFileRoute } from "@tanstack/react-router";

const CORS = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, PATCH, OPTIONS", "access-control-allow-headers": "authorization, x-api-key, content-type" };
async function run({ request, params }: { request: Request; params: { workspaceId: string; _splat?: string } }) {
  const { handleApi } = await import("@/lib/api-public.server");
  const r = await handleApi(request, params.workspaceId, params._splat ?? "");
  for (const [k, v] of Object.entries(CORS)) r.headers.set(k, v);
  return r;
}

export const Route = createFileRoute("/api/public/v1/$workspaceId/$")({
  server: {
    handlers: {
      GET: run, POST: run, PATCH: run,
      OPTIONS: async () => new Response(null, { status: 204, headers: CORS }),
    },
  },
});
