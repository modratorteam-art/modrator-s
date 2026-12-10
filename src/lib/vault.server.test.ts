import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom, mockRpc } = vi.hoisted(() => ({ mockFrom: vi.fn(), mockRpc: vi.fn() }));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: mockFrom, rpc: mockRpc },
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


describe("atomic vault rotation", () => {
  const original = "original-test-material-01234567890123456789";
  const next = "next-test-material-012345678901234567890123";
  let key: string;
  let previous: string | null;
  let ring: { ciphertext: string; iv: string } | null;
  let stored: { ciphertext: string; iv: string };
  let rejectCommit: boolean;

  beforeEach(async () => {
    vi.resetModules();
    delete process.env["PLATFORM_MASTER_KEY"];
    mockRpc.mockReset();
    key = original; previous = null; ring = null; rejectCommit = false;
    const { sealSecret } = await import("@/core/billing/secret-box");
    const box = await sealSecret("fixture-private-value", original);
    stored = { ...box, ciphertext: "v2:" + box.ciphertext };
    mockFrom.mockImplementation((table: string) => {
      let columns = "";
      const builder = {
        select: (value: string) => { columns = value; return builder; },
        eq: () => builder, order: () => builder,
        maybeSingle: async () => ({ data: { master_key: key, previous_master_key: previous,
          retired_keys_ciphertext: ring?.ciphertext ?? null, retired_keys_iv: ring?.iv ?? null }, error: null }),
        range: async () => ({ data: table === "oauth_connections" && columns.includes("access_token_ciphertext")
          ? [{ id: "fixture-id", access_token_ciphertext: stored.ciphertext, access_token_iv: stored.iv }] : [], error: null }),
      };
      return builder;
    });
    mockRpc.mockImplementation(async (_name: string, args: {
      p_expected_key: string; p_new_key: string; p_retired_ciphertext: string; p_retired_iv: string;
      p_patches: Array<{ ciphertext: string; iv: string }>;
    }) => {
      if (rejectCommit || key !== args.p_expected_key) return { data: null, error: { code: "40001" } };
      const patch = args.p_patches[0];
      if (!patch) throw new Error("missing fixture patch");
      stored = { ciphertext: patch.ciphertext, iv: patch.iv };
      key = args.p_new_key;
      ring = { ciphertext: args.p_retired_ciphertext, iv: args.p_retired_iv };
      return { data: args.p_patches.length, error: null };
    });
  });

  it("reseals OAuth boxes and keeps their plaintext after rotation", async () => {
    const { vaultRotateMasterKey, vaultOpen } = await import("./vault.server");
    expect(await vaultRotateMasterKey(next)).toEqual({ rotated: 1 });
    const result = await vaultOpen(stored, []);
    expect(result.plain === "fixture-private-value").toBe(true);
    expect(mockRpc).toHaveBeenCalledOnce();
  });
  it("opens and upgrades an in-flight old box after rotation", async () => {
    const old = { ...stored };
    const { vaultRotateMasterKey, vaultOpen } = await import("./vault.server");
    await vaultRotateMasterKey(next);
    const result = await vaultOpen(old, []);
    expect(result.plain === "fixture-private-value").toBe(true);
    expect(result.upgraded).not.toBeNull();
    if (!result.upgraded) throw new Error("upgrade missing");
    expect((await vaultOpen(result.upgraded, [])).plain === "fixture-private-value").toBe(true);
  });
  it("keeps multiple retired generations recoverable", async () => {
    const old = { ...stored };
    const { vaultRotateMasterKey, vaultOpen } = await import("./vault.server");
    await vaultRotateMasterKey(next);
    await vaultRotateMasterKey("third-test-material-012345678901234567890");
    expect((await vaultOpen(old, [])).plain === "fixture-private-value").toBe(true);
  });
  it("does not change the key or a box when the atomic commit conflicts", async () => {
    rejectCommit = true;
    const { vaultRotateMasterKey, vaultOpen } = await import("./vault.server");
    await expect(vaultRotateMasterKey(next)).rejects.toThrow("لم تُعتمد التغييرات");
    expect(key === original).toBe(true);
    expect((await vaultOpen(stored, [])).plain === "fixture-private-value").toBe(true);
  });
  it("upgrades legacy boxes using an explicitly supplied legacy key", async () => {
    const { sealSecret } = await import("@/core/billing/secret-box");
    const box = await sealSecret("legacy-fixture", original);
    const { vaultOpen } = await import("./vault.server");
    const result = await vaultOpen(box, [original]);
    expect(result.plain === "legacy-fixture").toBe(true);
    expect(result.upgraded?.ciphertext.startsWith("v2:")).toBe(true);
  });
  it("rejects invalid and unchanged rotation keys before committing", async () => {
    const { vaultRotateMasterKey } = await import("./vault.server");
    await expect(vaultRotateMasterKey("short")).rejects.toThrow();
    await expect(vaultRotateMasterKey(original)).rejects.toThrow();
    expect(mockRpc).not.toHaveBeenCalled();
  });
});
