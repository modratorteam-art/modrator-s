export type DafterConfig = {
  clientId: string;
  clientSecret: string;
  authorizeUrl: URL;
  tokenUrl: URL;
  userinfoUrl: URL;
  revokeUrl: URL | null;
  redirectUri: string;
};

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function providerUrl(value: string, field: string, optional = false): URL | null {
  if (!value && optional) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`إعداد ${field} غير صالح`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error(`يجب أن يستخدم ${field} HTTPS`);
  }
  if (url.username || url.password || url.hash) throw new Error(`إعداد ${field} غير صالح`);
  return url;
}

export function getDafterConfig(): DafterConfig | null {
  const clientId = env("DAFTER_CLIENT_ID");
  const clientSecret = env("DAFTER_CLIENT_SECRET");
  const authorize = env("DAFTER_AUTHORIZE_URL");
  const token = env("DAFTER_TOKEN_URL");
  const userinfo = env("DAFTER_USERINFO_URL");
  const baseValue = env("MODRATOR_PUBLIC_BASE_URL");
  if (!clientId && !clientSecret && !authorize && !token && !userinfo && !baseValue) return null;
  if (!clientId || !clientSecret || !authorize || !token || !userinfo || !baseValue) {
    throw new Error("إعداد تكامل Dafter غير مكتمل؛ يلزم ضبط قيم OAuth الخادمية");
  }
  if (clientId.length > 200 || clientSecret.length < 16 || clientSecret.length > 2048) {
    throw new Error("بيانات اعتماد Dafter غير صالحة");
  }
  const base = providerUrl(baseValue, "MODRATOR_PUBLIC_BASE_URL")!;
  if (base.pathname !== "/" || base.search || base.hash)
    throw new Error("يجب أن يكون MODRATOR_PUBLIC_BASE_URL عنوان أصل فقط");
  return {
    clientId,
    clientSecret,
    authorizeUrl: providerUrl(authorize, "DAFTER_AUTHORIZE_URL")!,
    tokenUrl: providerUrl(token, "DAFTER_TOKEN_URL")!,
    userinfoUrl: providerUrl(userinfo, "DAFTER_USERINFO_URL")!,
    revokeUrl: providerUrl(env("DAFTER_REVOKE_URL"), "DAFTER_REVOKE_URL", true),
    redirectUri: new URL("/oauth/callback/dafter", base.origin).toString(),
  };
}

export async function fetchProviderJson(
  url: URL,
  init: RequestInit,
  label: string,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(12_000) });
  } catch {
    throw new Error(`تعذر الاتصال بخدمة ${label}`);
  }
  const text = await response.text();
  if (text.length > 32_768) throw new Error(`استجابة ${label} أكبر من الحد المسموح`);
  let body: unknown;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`استجابة ${label} ليست JSON صالحاً`);
  }
  if (!response.ok || !body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error(`فشل طلب ${label} (${response.status})`);
  }
  return body as Record<string, unknown>;
}
