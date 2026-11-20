import { describe, expect, it, vi } from "vitest";

const captured = vi.hoisted(() => ({ post: undefined as undefined | ((args: { request: Request }) => Promise<Response>) }));

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { server: { handlers: { POST: typeof captured.post } } }) => {
    captured.post = options.server.handlers.POST;
    return options;
  },
}));

vi.mock("@/integrations/supabase/client.server", () => {
  throw new Error("Unsigned requests must not load database credentials");
});

import "@/routes/api/public/whatsapp/webhook";

describe("WhatsApp webhook caller identification", () => {
  it("rejects an unsigned request with 401 before loading credentials", async () => {
    const handler = captured.post;
    if (!handler) throw new Error("POST handler missing");
    const response = await handler({ request: new Request("https://example.com/api/public/whatsapp/webhook", { method: "POST", body: "{}" }) });
    expect(response.status).toBe(401);
  });

  it("rejects incomplete gateway identification with 401", async () => {
    const handler = captured.post;
    if (!handler) throw new Error("POST handler missing");
    const response = await handler({ request: new Request("https://example.com/api/public/whatsapp/webhook", { method: "POST", headers: { "x-lovable-delivery": "test-delivery" }, body: "{}" }) });
    expect(response.status).toBe(401);
  });
});