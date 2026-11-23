import { describe, expect, it } from "vitest";
import { buildOAuthDialogUrl, isCapturableBase, isMetaAuthError, judgeOAuthState, normalizeOAuthState, serverKeyKind, missingPageTasks, missingScopes, newOAuthState, normalizeBaseUrl, normalizeGraphVersion, redirectUriFor, REQUIRED_SCOPES, COMMENT_SCOPES, withFeedField } from "./meta";
import { openSecret, sealSecret } from "@/core/billing/secret-box";

describe("meta oauth helpers", () => {
  it("builds the consent URL with every required scope and the exact redirect", () => {
    const u = new URL(buildOAuthDialogUrl({ appId: "123456", redirectUri: redirectUriFor("https://x.app"), state: "s1", version: "v21.0" }));
    expect(u.pathname).toBe("/v21.0/dialog/oauth");
    expect(u.searchParams.get("redirect_uri")).toBe("https://x.app/api/public/meta/oauth/callback");
    expect(u.searchParams.get("scope")?.split(",")).toEqual([...REQUIRED_SCOPES, ...COMMENT_SCOPES]);
    expect(u.searchParams.get("state")).toBe("s1");
  });
  it("detects missing / declined permissions", () => {
    expect(missingScopes([{ permission: "pages_show_list", status: "granted" }, { permission: "pages_messaging", status: "declined" }])).toEqual(["pages_manage_metadata", "pages_messaging"]);
    expect(missingScopes(REQUIRED_SCOPES.map((p) => ({ permission: p, status: "granted" })))).toEqual([]);
    expect(missingScopes(null)).toEqual([...REQUIRED_SCOPES]);
  });
  it("requires the MESSAGING page task", () => {
    expect(missingPageTasks(["ANALYZE"])).toEqual(["MESSAGING"]);
    expect(missingPageTasks(["MESSAGING", "MODERATE"])).toEqual([]);
  });
  it("recognises expired/invalid token errors", () => {
    expect(isMetaAuthError('HTTP 400: {"error":{"message":"Error validating access token","type":"OAuthException","code":190}}')).toBe(true);
    expect(isMetaAuthError('HTTP 400: {"error":{"code":100}}')).toBe(false);
    expect(isMetaAuthError(null)).toBe(false);
  });
  it("validates base url and graph version", () => {
    expect(normalizeBaseUrl("https://a.b/path?x=1")).toBe("https://a.b");
    expect(normalizeBaseUrl("http://evil.com")).toBeNull();
    expect(normalizeGraphVersion("bad")).toBe("v21.0");
    expect(normalizeGraphVersion("v22.0")).toBe("v22.0");
  });
  it("generates unguessable 48-hex states", () => {
    const a = newOAuthState(), b = newOAuthState();
    expect(a).toMatch(/^[a-f0-9]{48}$/); expect(a).not.toBe(b);
  });
  it("page tokens round-trip encrypted and fail with another key (workspace isolation of secrets)", async () => {
    const k1 = "k".repeat(40), k2 = "z".repeat(40);
    const box = await sealSecret("EAAGpagetoken", k1);
    expect(box.ciphertext).not.toContain("EAAG");
    expect(await openSecret(box, k1)).toBe("EAAGpagetoken");
    await expect(openSecret(box, k2)).rejects.toBeTruthy();
  });
});

describe("facebook callback state checks", () => {
  const now = Date.parse("2026-11-16T09:00:00Z");
  const row = (p: Partial<{ consumed_at: string | null; user_token_ciphertext: string | null; expires_at: string }> = {}) =>
    ({ consumed_at: null, user_token_ciphertext: null, expires_at: "2026-11-16T09:10:00Z", ...p });
  it("accepts the returned state with spaces or upper-case letters", () => {
    expect(normalizeOAuthState(` ${"AB".repeat(24)} `)).toBe("ab".repeat(24));
    expect(normalizeOAuthState("short")).toBeNull();
    expect(normalizeOAuthState(null)).toBeNull();
  });
  it("names the exact reason instead of one generic error", () => {
    expect(judgeOAuthState(null, now)).toEqual({ kind: "fail", reason: "state_not_found" });
    expect(judgeOAuthState(row({ consumed_at: "2026-11-16T08:59:00Z" }), now)).toEqual({ kind: "fail", reason: "state_used" });
    expect(judgeOAuthState(row({ expires_at: "2026-11-16T08:59:59Z" }), now)).toEqual({ kind: "fail", reason: "state_expired" });
    expect(judgeOAuthState(row(), now)).toEqual({ kind: "proceed" });
  });
  it("a second callback hit after a successful first one continues instead of failing", () => {
    expect(judgeOAuthState(row({ user_token_ciphertext: "x" }), now)).toEqual({ kind: "resume" });
  });
  it("tells a service key from a public key without exposing it", () => {
    const jwt = (role: string) => `h.${btoa(JSON.stringify({ role })).replace(/=+$/, "")}.s`;
    expect(serverKeyKind(jwt("service_role"))).toBe("service");
    expect(serverKeyKind(jwt("anon"))).toBe("public");
    expect(serverKeyKind("sb_secret_abc")).toBe("service");
    expect(serverKeyKind("sb_publishable_abc")).toBe("public");
    expect(serverKeyKind(undefined)).toBe("missing");
  });
  it("only captures public https sites as the platform address", () => {
    expect(isCapturableBase("https://modrator.vercel.app/app/admin")).toBe(true);
    expect(isCapturableBase("https://id-preview--abc.lovable.app")).toBe(false);
    expect(isCapturableBase("http://localhost:8080")).toBe(false);
    expect(isCapturableBase("http://example.com")).toBe(false);
  });
});

describe("withFeedField", () => {
  it("adds the feed field only when both comment permissions are granted", () => {
    expect(withFeedField(["messages"], ["pages_read_engagement", "pages_manage_engagement"])).toEqual(["messages", "feed"]);
    expect(withFeedField(["messages"], ["pages_read_engagement"])).toBeNull();
  });
});
