import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { master_key: "m".repeat(64) } }) }) }) }) },
}));
import { metaSecret, saveMetaSecret, secretStatuses } from "./meta.server";

function fakeDb() {
  const row: Record<string, any> = { id: 1 };
  const db: any = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { ...row } }) }) }),
      update: (p: any) => ({ eq: () => ({ select: async () => { Object.assign(row, p); return { data: [{ id: 1 }], error: null }; } }) }),
    }),
  };
  return { db, row };
}

describe("meta secrets", () => {
  beforeEach(() => { delete process.env["META_TOKENS_ENC_KEY"]; process.env["SUPABASE_SERVICE_ROLE_KEY"] = "s".repeat(40); delete process.env["META_APP_SECRET"]; });

  it("stores encrypted and status never contains the value", async () => {
    const { db, row } = fakeDb();
    const secret = "0123456789abcdef0123456789ab8f2a";
    await saveMetaSecret(db, "appSecret", secret);
    expect(JSON.stringify(row)).not.toContain(secret);
    const s = await secretStatuses(db);
    expect(JSON.stringify(s.secrets)).not.toContain(secret);
    expect(s.secrets.appSecret).toMatchObject({ set: true, source: "db", last4: "8f2a" });
    expect(await metaSecret(db, "appSecret")).toBe(secret);
  });

  it("falls back to env when no DB value, and after delete", async () => {
    const { db } = fakeDb();
    process.env["META_APP_SECRET"] = "from-env";
    expect(await metaSecret(db, "appSecret")).toBe("from-env");
    await saveMetaSecret(db, "appSecret", "0123456789abcdef0123456789abcdef");
    await saveMetaSecret(db, "appSecret", null);
    expect(await metaSecret(db, "appSecret")).toBe("from-env");
  });
});
