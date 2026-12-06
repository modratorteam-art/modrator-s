import { describe, expect, it } from "vitest";
import { createDafterSignature, verifyDafterSignature } from "./signature";

describe("Dafter request signatures", () => {
  const secret = "test-shared-secret";
  const rawBody = '{"order_id":"123","total":25.5}';

  it("creates the required sha256=<lowercase hex> format", async () => {
    const signature = await createDafterSignature(rawBody, secret);
    expect(signature).toMatch(/^sha256=[0-9a-f]{64}$/);
  });

  it("accepts a valid signature over the exact raw body", async () => {
    const signature = await createDafterSignature(rawBody, secret);
    await expect(verifyDafterSignature(rawBody, signature, secret)).resolves.toBe(true);
  });

  it("rejects a body changed after signing, including whitespace changes", async () => {
    const signature = await createDafterSignature(rawBody, secret);
    await expect(
      verifyDafterSignature('{ "order_id":"123","total":25.5}', signature, secret),
    ).resolves.toBe(false);
  });

  it("rejects an incorrect signature", async () => {
    await expect(verifyDafterSignature(rawBody, `sha256=${"0".repeat(64)}`, secret)).resolves.toBe(
      false,
    );
  });

  it("rejects a missing or malformed signature", async () => {
    await expect(verifyDafterSignature(rawBody, null, secret)).resolves.toBe(false);
    await expect(verifyDafterSignature(rawBody, "", secret)).resolves.toBe(false);
    await expect(verifyDafterSignature(rawBody, "sha256=not-hex", secret)).resolves.toBe(false);
  });

  it("rejects a signature generated with a different secret", async () => {
    const signature = await createDafterSignature(rawBody, secret);
    await expect(verifyDafterSignature(rawBody, signature, "another-secret")).resolves.toBe(false);
  });
});
