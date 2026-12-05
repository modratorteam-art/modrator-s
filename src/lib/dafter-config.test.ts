import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpcMock } = vi.hoisted(() => ({ rpcMock: vi.fn() }));

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { rpc: rpcMock },
}));

import { getDafterConfig } from "@/lib/dafter-config.server";

const envKeys = [
  "DAFTER_CLIENT_ID",
  "DAFTER_CLIENT_SECRET",
  "DAFTER_AUTHORIZE_URL",
  "DAFTER_TOKEN_URL",
  "DAFTER_USERINFO_URL",
  "DAFTER_REVOKE_URL",
  "MODRATOR_PUBLIC_BASE_URL",
] as const;

describe("getDafterConfig", () => {
  beforeEach(() => {
    for (const key of envKeys) delete process.env[key];
    rpcMock.mockReset();
    rpcMock.mockResolvedValue({
      data: [
        {
          client_id: "test-client-id",
          client_secret: "a-secure-test-secret-value",
          authorize_url: "https://dafter.example/oauth/authorize",
          token_url: "https://dafter.example/api/public/oauth/token",
          userinfo_url: "https://dafter.example/api/public/oauth/userinfo",
          revoke_url: "https://dafter.example/api/public/oauth/revoke",
          public_base_url: "https://modrator.example",
        },
      ],
      error: null,
    });
  });

  it("loads the provider configuration from the server-only Vault RPC", async () => {
    const config = await getDafterConfig();

    expect(rpcMock).toHaveBeenCalledWith("get_dafter_oauth_config");
    expect(config?.clientId).toBe("test-client-id");
    expect(config?.authorizeUrl.href).toBe("https://dafter.example/oauth/authorize");
    expect(config?.tokenUrl.href).toBe("https://dafter.example/api/public/oauth/token");
    expect(config?.userinfoUrl.href).toBe("https://dafter.example/api/public/oauth/userinfo");
    expect(config?.revokeUrl?.href).toBe("https://dafter.example/api/public/oauth/revoke");
    expect(config?.redirectUri).toBe("https://modrator.example/oauth/callback/dafter");
  });
});
