import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openSecret, sealSecret } from "@/core/billing/secret-box";
import {
  constantTimeEqual,
  hashClientSecret,
  isPkceChallenge,
  isPkceVerifier,
  isSafeOAuthRedirectUri,
  randomBase64Url,
  sha256Base64Url,
  verifyClientSecret,
} from "./oauth-core";

Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

describe("OAuth security primitives", () => {
  it("generates a valid S256 challenge and rejects malformed verifiers", async () => {
    const verifier = randomBase64Url(32);
    const challenge = await sha256Base64Url(verifier);
    expect(isPkceVerifier(verifier)).toBe(true);
    expect(isPkceChallenge(challenge)).toBe(true);
    expect(await sha256Base64Url(verifier)).toBe(challenge);
    expect(isPkceVerifier("short")).toBe(false);
    expect(isPkceChallenge("A".repeat(44))).toBe(false);
  });

  it("stores a salted client-secret hash and verifies only the original secret", async () => {
    const secret = randomBase64Url(32);
    const other = randomBase64Url(32);
    const stored = await hashClientSecret(secret, "abcdefghijklmnop");
    expect(stored).not.toContain(secret);
    expect(await verifyClientSecret(secret, stored)).toBe(true);
    expect(await verifyClientSecret(other, stored)).toBe(false);
    expect(await verifyClientSecret(secret, "invalid")).toBe(false);
  });

  it("compares equal-length strings without early character exit", () => {
    expect(constantTimeEqual("abcdef", "abcdef")).toBe(true);
    expect(constantTimeEqual("abcdef", "abcdeg")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
  });

  it("encrypts an opaque token at rest and only decrypts it with the same key", async () => {
    const token = `secret-${randomBase64Url(32)}`;
    const key = randomBase64Url(48);
    const box = await sealSecret(token, key);
    expect(box.ciphertext).not.toContain(token);
    expect(await openSecret(box, key)).toBe(token);
    await expect(openSecret(box, randomBase64Url(48))).rejects.toThrow();
  });

  it("allows only HTTPS callback URIs except local development and rejects open redirects", () => {
    expect(isSafeOAuthRedirectUri("https://dafter.app/oauth/return")).toBe(true);
    expect(isSafeOAuthRedirectUri("http://localhost:3000/oauth/return")).toBe(true);
    expect(isSafeOAuthRedirectUri("http://dafter.app/oauth/return")).toBe(false);
    expect(isSafeOAuthRedirectUri("javascript:alert(1)")).toBe(false);
    expect(isSafeOAuthRedirectUri("https://user:pass@example.com/callback")).toBe(false);
    expect(isSafeOAuthRedirectUri("https://example.com/callback#code")).toBe(false);
    expect(isSafeOAuthRedirectUri("//example.com/callback")).toBe(false);
  });
});
