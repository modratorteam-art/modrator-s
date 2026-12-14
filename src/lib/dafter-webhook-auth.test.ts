import { beforeEach, describe, expect, it, vi } from "vitest";
import { createDafterSignature } from "@/core/integrations/dafter/signature";

const OURS = "a".repeat(64);
const THEIRS = "b".repeat(64);
const body = JSON.stringify({ modrator_order_id: "order-1", status: "in_delivery" });
const installation = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const stored = vi.fn(async () => OURS);
const save = vi.fn(async (_secret: string) => undefined);
const token = vi.fn(async (_userId: string) => "installation-token");
let activeUser: string | null = "user-1";

vi.mock("@/lib/dafter-config.server", () => ({
  DAFTER_DEFAULT_ORIGIN: "https://dafter.example",
  getConfiguredDafterWebhookSecret: stored,
  saveDafterWebhookSecret: save,
}));
vi.mock("@/lib/dafter-client.server", () => ({ dafterAccessTokenForUser: token }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: activeUser ? { user_id: activeUser } : null,
              error: null,
            }),
          }),
        }),
      }),
    }),
  },
}));

const { verifyDafterWebhook } = await import("./dafter-webhook-auth.server");

beforeEach(() => {
  activeUser = "user-1";
  stored.mockClear();
  save.mockClear();
  token.mockClear();
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ secret: THEIRS })));
});

describe("Dafter webhook verification", () => {
  it("accepts a request signed with the stored secret without calling Dafter", async () => {
    const signature = await createDafterSignature(body, OURS);
    expect(await verifyDafterWebhook(body, signature, installation(1))).toBe("verified");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("re-syncs the secret from Dafter over OAuth when the stored one does not match", async () => {
    const signature = await createDafterSignature(body, THEIRS);
    expect(await verifyDafterWebhook(body, signature, installation(2))).toBe("verified");
    const call = vi.mocked(fetch).mock.calls[0];
    expect(String(call?.[0])).toBe(
      "https://dafter.example/api/public/integrations/modrator/webhook-secret",
    );
    const headers = new Headers(call?.[1]?.headers);
    expect(headers.get("authorization")).toBe("Bearer installation-token");
    expect(headers.get("x-dafter-installation-id")).toBe(installation(2));
    expect(save).toHaveBeenCalledWith(THEIRS);
  });

  it("never accepts an active installation id in place of a valid signature", async () => {
    const forged = `sha256=${"0".repeat(64)}`;
    expect(await verifyDafterWebhook(body, forged, installation(3))).toBe("invalid");
    expect(save).not.toHaveBeenCalled();
  });

  it("rejects a mismatched signature when no installation is named", async () => {
    const signature = await createDafterSignature(body, THEIRS);
    expect(await verifyDafterWebhook(body, signature, null)).toBe("invalid");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects when the installation is not active, without asking Dafter", async () => {
    activeUser = null;
    const signature = await createDafterSignature(body, THEIRS);
    expect(await verifyDafterWebhook(body, signature, installation(4))).toBe("invalid");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("keeps rejecting while Dafter does not hand out a secret", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("not found", { status: 404 })));
    const signature = await createDafterSignature(body, THEIRS);
    expect(await verifyDafterWebhook(body, signature, installation(5))).toBe("invalid");
    expect(save).not.toHaveBeenCalled();
  });

  it("asks Dafter at most once a minute per installation", async () => {
    const forged = `sha256=${"0".repeat(64)}`;
    await verifyDafterWebhook(body, forged, installation(6));
    await verifyDafterWebhook(body, forged, installation(6));
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
