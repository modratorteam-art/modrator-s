export const APPROVED_APP_IDS = ["modrator", "dafter", "kassebni"] as const;

export type ApprovedAppId = (typeof APPROVED_APP_IDS)[number];

export const OAUTH_SCOPES = [
  "integration.connect",
  "orders.read",
  "orders.write",
  "products.read",
  "customers.read",
] as const;

export type OAuthScope = (typeof OAUTH_SCOPES)[number];

export type ApprovedAppPublicInfo = {
  appId: ApprovedAppId;
  name: string;
  description: string;
  tasks: readonly string[];
};

export const APPROVED_APPS_PUBLIC: Record<ApprovedAppId, ApprovedAppPublicInfo> = {
  modrator: {
    appId: "modrator",
    name: "Modrator",
    description: "ربط مباشر وآمن بين Dafter وتطبيق Modrator.",
    tasks: ["نقل الطلبات", "تحديث حالات الطلبات", "مزامنة العملاء"],
  },
  dafter: {
    appId: "dafter",
    name: "Dafter",
    description: "ربط مباشر وآمن بين Modrator وتطبيق Dafter.",
    tasks: ["نقل الطلبات", "تحديث حالات الطلبات", "مزامنة المنتجات"],
  },
  kassebni: {
    appId: "kassebni",
    name: "Kassebni",
    description: "ربط مباشر وآمن بين Modrator وتطبيق Kassebni.",
    tasks: ["نقل الطلبات", "تحديث حالات الطلبات", "مزامنة حالات الشحن"],
  },
};

export const OAUTH_SCOPE_LABELS: Record<OAuthScope, string> = {
  "integration.connect": "إنشاء وإدارة الاتصال الآمن بين الحسابين",
  "orders.read": "عرض بيانات الطلبات",
  "orders.write": "إنشاء وتحديث الطلبات",
  "products.read": "عرض بيانات المنتجات والمخزون",
  "customers.read": "عرض بيانات العملاء",
};

const approvedAppSet = new Set<string>(APPROVED_APP_IDS);
const scopeSet = new Set<string>(OAUTH_SCOPES);

export function isApprovedAppId(value: unknown): value is ApprovedAppId {
  return typeof value === "string" && approvedAppSet.has(value);
}

export function isCustomOAuthProviderId(value: unknown): boolean {
  return typeof value === "string" && /^custom_[0-9a-f-]{36}$/i.test(value);
}

export function isKnownOAuthScope(value: string): value is OAuthScope {
  return scopeSet.has(value);
}

export function getApprovedAppPublicInfo(appId: ApprovedAppId): ApprovedAppPublicInfo {
  return APPROVED_APPS_PUBLIC[appId];
}

export function getOAuthScopeLabel(scope: string): string {
  return isKnownOAuthScope(scope) ? OAUTH_SCOPE_LABELS[scope] : scope;
}

export type IntegrationStatus = "connected" | "disconnected" | "needs_reauth";

export type IntegrationSummary = {
  appId: string;
  name: string;
  description: string;
  tasks: readonly string[];
  clientConfig: {
    baseUrl: string | null;
    metadataUrl: string | null;
    authorizationUrl: string | null;
    tokenUrl: string | null;
    revocationUrl: string | null;
    clientId: string;
    clientSecretConfigured: boolean;
    scopes: string[];
    pkceMethod: "S256";
    grantTypes: ["authorization_code", "refresh_token"];
    responseTypes: ["code"];
    tokenEndpointAuthMethod: "client_secret_basic" | "client_secret_post" | "none";
  };
  /** Legacy aggregate status kept for compatibility; use direction-specific statuses in new UI. */
  status: IntegrationStatus;
  outboundStatus: IntegrationStatus;
  inboundStatus: IntegrationStatus;
  connectedAt: string | null;
  lastRefreshedAt: string | null;
  outboundConnectedAt: string | null;
  inboundConnectedAt: string | null;
  outboundEnabled: boolean;
  inboundEnabled: boolean;
  canConnect: boolean;
  canReceive: boolean;
};
