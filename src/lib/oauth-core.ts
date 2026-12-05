const encoder = new TextEncoder();
const OAUTH_SCOPE = "user:profile";

export function randomBase64Url(byteLength = 32): string {
  if (!Number.isInteger(byteLength) || byteLength < 16 || byteLength > 128) {
    throw new Error("Invalid random byte length");
  }
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return bytesToBase64Url(bytes);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function sha256Base64Url(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return bytesToBase64Url(new Uint8Array(digest));
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function constantTimeEqual(a: string, b: string): boolean {
  const left = encoder.encode(a);
  const right = encoder.encode(b);
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i]! ^ right[i]!;
  return diff === 0;
}

export async function hashClientSecret(
  secret: string,
  salt = randomBase64Url(16),
): Promise<string> {
  if (secret.length < 32 || secret.length > 512) throw new Error("Invalid client secret");
  return `${salt}.${await sha256Hex(`${salt}.${secret}`)}`;
}

export async function verifyClientSecret(secret: string, stored: string): Promise<boolean> {
  const dot = stored.indexOf(".");
  if (dot < 16 || dot === stored.length - 1 || secret.length < 32 || secret.length > 512)
    return false;
  const salt = stored.slice(0, dot);
  const expected = stored.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(salt) || !/^[a-f0-9]{64}$/.test(expected)) return false;
  return constantTimeEqual(await sha256Hex(`${salt}.${secret}`), expected);
}

export function isPkceVerifier(value: string): boolean {
  return value.length >= 43 && value.length <= 128 && /^[A-Za-z0-9._~-]+$/.test(value);
}

export function isPkceChallenge(value: string): boolean {
  return value.length === 43 && /^[A-Za-z0-9_-]{43}$/.test(value);
}

export function isSafeOAuthRedirectUri(value: string): boolean {
  if (!value || value.length > 2048 || value.trim() !== value) return false;
  try {
    const url = new URL(value);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
    if (url.username || url.password || url.hash) return false;
    if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return false;
    return !!url.hostname;
  } catch {
    return false;
  }
}

export function parseScopes(value: string): string[] | null {
  const scopes = [...new Set(value.trim().split(/\s+/).filter(Boolean))];
  if (!scopes.length || scopes.length > 8) return null;
  if (scopes.some((scope) => scope !== OAUTH_SCOPE)) return null;
  return scopes;
}

export function appendOAuthParams(redirectUri: string, params: Record<string, string>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

export function decodeBasicAuthorization(
  value: string | null,
): { clientId: string; clientSecret: string } | null {
  if (!value?.startsWith("Basic ") || value.length > 2048) return null;
  try {
    const binary = atob(value.slice(6).trim());
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    const colon = decoded.indexOf(":");
    if (colon <= 0) return null;
    const clientId = decoded.slice(0, colon);
    const clientSecret = decoded.slice(colon + 1);
    if (clientId.length > 160 || !clientSecret) return null;
    return { clientId, clientSecret };
  } catch {
    return null;
  }
}

export function safeInt(value: unknown, fallback: number, max: number): number {
  const number =
    typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(number) || number <= 0) return fallback;
  return Math.min(Math.floor(number), max);
}
