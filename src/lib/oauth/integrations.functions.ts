import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireAdmin } from "@/lib/admin/admin.functions";
import { getOAuthClientCallbackUrl } from "./metadata.server";
import { getOAuthScopeLabel, type IntegrationSummary } from "./apps";

const appIdSchema = z.object({
  appId: z
    .string()
    .max(64)
    .regex(/^(modrator|dafter|kassebni|custom_[0-9a-f-]{36}|partner_[A-Za-z0-9_-]{8,})$/i),
});

const providerInputSchema = z.object({
  appId: z.string().max(64).optional(),
  name: z.string().trim().min(1).max(120),
  outboundEnabled: z.boolean().optional().default(true),
  inboundEnabled: z.boolean().optional().default(true),
  issuerUrl: z.string().max(2048).optional(),
  metadataUrl: z.string().max(2048).optional(),
  authorizationUrl: z.string().max(2048).optional(),
  tokenUrl: z.string().max(2048).optional(),
  revocationUrl: z.string().max(2048).optional(),
  clientId: z.string().trim().min(1).max(512),
  clientSecret: z.string().max(4096).optional(),
  clearClientSecret: z.boolean().optional(),
  scopes: z.array(z.string().max(120)).max(50),
  tokenEndpointAuthMethod: z.enum(["client_secret_basic", "client_secret_post", "none"]),
});

const callbackSchema = z.object({
  code: z.string().max(512).nullable().optional(),
  state: z.string().max(512).nullable().optional(),
  error: z.string().max(128).nullable().optional(),
});

const authorizeParamsSchema = z.object({
  response_type: z.string().max(64).nullable().optional(),
  client_id: z.string().max(128).nullable().optional(),
  redirect_uri: z.string().max(2048).nullable().optional(),
  scope: z.string().max(512).nullable().optional(),
  state: z.string().max(512).nullable().optional(),
  code_challenge: z.string().max(128).nullable().optional(),
  code_challenge_method: z.string().max(32).nullable().optional(),
});

const consentDecisionSchema = authorizeParamsSchema.extend({
  decision: z.enum(["approve", "deny"]),
});

export const listIntegrationsFn = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ integrations: IntegrationSummary[] }> => {
    const { listWorkspaceIntegrations } = await import("./client.server");
    const integrations = await listWorkspaceIntegrations(context.userId);
    return { integrations };
  });

export const saveOAuthProviderFn = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((data) => providerInputSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { saveOAuthProvider } = await import("./providers.server");
    return saveOAuthProvider(context.userId, data);
  });

export const readOAuthProviderMetadataFn = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((data) => z.object({ metadataUrl: z.string().max(2048).url() }).parse(data))
  .handler(async ({ data }) => {
    const { readOAuthProviderMetadata } = await import("./providers.server");
    return readOAuthProviderMetadata(data.metadataUrl);
  });

export const testOAuthProviderFn = createServerFn({ method: "POST" })
  .middleware([requireAdmin])
  .inputValidator((data) =>
    z
      .object({
        authorizationUrl: z.string().max(2048).url(),
        tokenUrl: z.string().max(2048).url(),
        revocationUrl: z.string().max(2048).url().optional(),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const { probeOAuthProvider } = await import("./providers.server");
    return probeOAuthProvider(data);
  });

export const startIntegrationConnectFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => appIdSchema.parse(data))
  .handler(async ({ data, context }) => {
    const request = getRequest();
    const redirectUri = getOAuthClientCallbackUrl(request);
    if (!redirectUri) {
      return {
        ok: false as const,
        code: "callback_url_unconfigured",
        message: "تعذر تحديد رابط العودة العام والموثوق لهذا النشر.",
      };
    }
    const { startOutboundOAuth } = await import("./client.server");
    const result = await startOutboundOAuth({
      userId: context.userId,
      appId: data.appId,
      redirectUri,
    });
    if (!result.ok) {
      return { ok: false as const, code: result.code, message: result.message };
    }
    return { ok: true as const, authorizeUrl: result.authorizeUrl };
  });

export const completeIntegrationCallbackFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => callbackSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { completeOutboundOAuth } = await import("./client.server");
    return completeOutboundOAuth({
      userId: context.userId,
      code: data.code ?? null,
      state: data.state ?? null,
      error: data.error ?? null,
    });
  });

export const disconnectIntegrationFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) =>
    appIdSchema
      .extend({ direction: z.enum(["inbound", "outbound"]).default("outbound") })
      .parse(data),
  )
  .handler(async ({ data, context }) => {
    const { disconnectAppIntegration } = await import("./client.server");
    return disconnectAppIntegration({
      userId: context.userId,
      appId: data.appId,
      direction: data.direction,
    });
  });

export const inspectOAuthConsentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => authorizeParamsSchema.parse(data))
  .handler(async ({ data }) => {
    const { validateAuthorizationRequest } = await import("./server.server");
    const validated = await validateAuthorizationRequest({
      responseType: data.response_type,
      clientId: data.client_id,
      redirectUri: data.redirect_uri,
      scope: data.scope,
      state: data.state,
      codeChallenge: data.code_challenge,
      codeChallengeMethod: data.code_challenge_method,
    });
    if (!validated.ok) {
      return {
        ok: false as const,
        error: validated.error,
        errorDescription: validated.errorDescription,
        safeRedirectErrorUrl: validated.safeRedirectErrorUrl,
      };
    }
    return {
      ok: true as const,
      appId: validated.app.appId,
      appName: validated.app.name,
      appDescription: validated.app.description,
      scopes: validated.scopes.map((scope) => ({
        scope,
        label: getOAuthScopeLabel(scope),
      })),
    };
  });

export const decideOAuthConsentFn = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data) => consentDecisionSchema.parse(data))
  .handler(async ({ data, context }) => {
    const { validateAuthorizationRequest, issueAuthorizationCode } =
      await import("./server.server");
    const validated = await validateAuthorizationRequest({
      responseType: data.response_type,
      clientId: data.client_id,
      redirectUri: data.redirect_uri,
      scope: data.scope,
      state: data.state,
      codeChallenge: data.code_challenge,
      codeChallengeMethod: data.code_challenge_method,
    });
    if (!validated.ok) {
      return {
        ok: false as const,
        error: validated.error,
        errorDescription: validated.errorDescription,
        safeRedirectErrorUrl: validated.safeRedirectErrorUrl,
      };
    }

    if (data.decision === "deny") {
      const url = new URL(validated.redirectUri);
      url.searchParams.set("error", "access_denied");
      url.searchParams.set("state", validated.state);
      return { ok: true as const, redirectUrl: url.toString() };
    }

    const issued = await issueAuthorizationCode({
      userId: context.userId,
      validated,
    });
    return { ok: true as const, redirectUrl: issued.redirectUrl };
  });
