/** Public browser configuration. Only the Supabase URL and publishable key belong here. */
export const SUPABASE_PUBLIC_CONFIG = {
  url: "https://jfrxxqdkkfcdmzhxbybw.supabase.co",
  publishableKey: "sb_publishable_YOQRoLs1Z0_vlKMfuZvxwQ_9_SFGG_p",
} as const;

declare global {
  interface ImportMetaEnv {
    readonly VITE_SUPABASE_URL?: string;
    readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  }
}
