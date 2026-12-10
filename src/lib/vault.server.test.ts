import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mockFrom },
}));

function setVaultRow(value: { data?: unknown; error?: unknown }, writeResult = { error: null }) {
  // The mock models Supabase's dynamically chained query builder.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const builder: any = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => value,
    upsert: async () => writeResult,
  };
  mockFrom.mockReturnValue(builder);
}

describe("platform vault master key recovery", () => {
  beforeEach(() => {
    vi.resetModules();
    mockFrom.mockReset();
    delete process.env["PLATFORM_MASTER_KEY"];
  });

  it("prefers the persisted platform key over an emergency environment key", async () => {
    process.env["PLATFORM_MASTER_KEY"] = "emergency-key-material-0123456789";
    setVaultRow({ data: { master_key: "database-key-material-012345678901" }, error: null });
    const { masterKey } = await import("./vault.server");
    await expect(masterKey()).resolves.toBe("database-key-material-012345678901");
    expect(mockFrom).toHaveBeenCalledWith("platform_vault");
  });

  it("seeds an empty vault from the configured emergency key instead of inventing a key", async () => {
    const fallback = "emergency-key-material-01234567890123456789";
    process.env["PLATFORM_MASTER_KEY"] = fallback;
    setVaultRow({ data: null, error: null });
    const { masterKey } = await import("./vault.server");
    await expect(masterKey()).resolves.toBe(fallback);
  });

  it("fails closed when both the database key and fallback are missing", async () => {
    setVaultRow({ data: null, error: null });
    const { masterKey } = await import("./vault.server");
    await expect(masterKey()).rejects.toThrow("لن يتم إنشاء مفتاح بديل عشوائي");
  });

  it("uses the environment fallback only when the database cannot be read", async () => {
    const fallback = "emergency-key-material-01234567890123456789";
    process.env["PLATFORM_MASTER_KEY"] = fallback;
    setVaultRow({ data: null, error: { code: "DB_UNAVAILABLE" } });
    const { masterKey } = await import("./vault.server");
    await expect(masterKey()).resolves.toBe(fallback);
  });

  it("rejects a too-short emergency key without attempting to use it", async () => {
    process.env["PLATFORM_MASTER_KEY"] = "short";
    setVaultRow({ data: null, error: null });
    const { masterKey } = await import("./vault.server");
    await expect(masterKey()).rejects.toThrow("مرجع مفتاح الخزانة غير صالح");
  });
});
