// Billing queries/mutations for the UI. All writes go through server functions (src/lib/billing.functions.ts).
import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import * as F from "./billing.functions";

export const OP_LABEL: Record<string, string> = {
  ai_intent_call: "تحليل نية", ai_reply_call: "صياغة رد", ai_card_review: "مراجعة بطاقة توجيه", ai_image_describe: "قراءة صورة", ai_voice_transcribe: "تفريغ صوت",
};
export const FUNDING_LABEL: Record<string, string> = { free: "بدون تسعير", trial: "رصيد التجربة", paid: "الرصيد المدفوع" };
export const DEPOSIT_STATUS: Record<string, string> = { pending: "قيد المراجعة", approved: "مقبول", rejected: "مرفوض" };
export const PRICE_SOURCE: Record<string, string> = {
  provider_actual: "تكلفة فعلية من المزوّد", configured_rate: "سعر معتمد من الأدمن (ليس تكلفة فعلية)", estimated: "تقديري", unavailable: "غير متاح",
};
export const egp = (v: number) => `${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} ج.م`;

function useQ<T>(key: unknown[], fn: () => Promise<T>, enabled = true) {
  return useQuery(queryOptions({ queryKey: key, queryFn: fn, enabled }));
}
function useM<I, O>(fn: (i: I) => Promise<O>, invalidate: string[]) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => { for (const k of invalidate) qc.invalidateQueries({ queryKey: [k] }); } });
}

export function useWallet(workspaceId: string) {
  const fn = useServerFn(F.getWallet);
  return useQ(["wallet-egp", workspaceId], () => fn({ data: { workspaceId } }));
}
export function useCreateDeposit() {
  const fn = useServerFn(F.createDeposit);
  return useM((v: Parameters<typeof fn>[0]["data"]) => fn({ data: v }), ["wallet-egp"]);
}
export function useActivateSupport() {
  const fn = useServerFn(F.activateSupportCode);
  return useM((v: { workspaceId: string; code: string }) => fn({ data: v }), ["wallet-egp"]);
}
export function usePlatformRole() {
  const fn = useServerFn(F.getPlatformRole);
  return useQ(["platform-role"], () => fn());
}
export function useReceiptUrl() {
  const fn = useServerFn(F.receiptUrl);
  return (id: string) => fn({ data: { id } });
}

// Admin
export function useAdminPricing() { const fn = useServerFn(F.adminPricing); return useQ(["admin-pricing"], () => fn()); }
export function useSaveBilling() { const fn = useServerFn(F.saveBillingSettings); return useM((v: Parameters<typeof fn>[0]["data"]) => fn({ data: v }), ["admin-pricing"]); }
export function useAddRate() { const fn = useServerFn(F.addModelRate); return useM((v: Parameters<typeof fn>[0]["data"]) => fn({ data: v }), ["admin-pricing"]); }
export function useSyncNow() { const fn = useServerFn(F.syncPricingNow); return useM(() => fn(), ["admin-pricing"]); }
export function useAdminFinance() { const fn = useServerFn(F.adminFinance); return useQ(["admin-finance"], () => fn()); }
export function useAdminPayments(status: "pending" | "approved" | "rejected" | "all") { const fn = useServerFn(F.adminPayments); return useQ(["admin-payments", status], () => fn({ data: { status } })); }
export function useReviewPayment() { const fn = useServerFn(F.reviewPayment); return useM((v: Parameters<typeof fn>[0]["data"]) => fn({ data: v }), ["admin-payments", "admin-finance", "admin-accounts"]); }
export function useCashNumbers() { const fn = useServerFn(F.adminCashNumbers); return useQ(["admin-cash"], () => fn()); }
export function useSaveCash() { const fn = useServerFn(F.saveCashNumber); return useM((v: Parameters<typeof fn>[0]["data"]) => fn({ data: v }), ["admin-cash"]); }
export function useDeleteCash() { const fn = useServerFn(F.deleteCashNumber); return useM((id: string) => fn({ data: { id } }), ["admin-cash"]); }
export function useAdminAccounts(search: string) { const fn = useServerFn(F.adminAccounts); return useQ(["admin-accounts", search], () => fn({ data: { search } })); }
export function useAdjustBalance() { const fn = useServerFn(F.adjustBalance); return useM((v: Parameters<typeof fn>[0]["data"]) => fn({ data: v }), ["admin-accounts", "admin-finance"]); }
export function useSetTrial() { const fn = useServerFn(F.setTrialTokens); return useM((v: Parameters<typeof fn>[0]["data"]) => fn({ data: v }), ["admin-accounts"]); }
export function useSupportCodes() { const fn = useServerFn(F.adminSupportCodes); return useQ(["admin-codes"], () => fn()); }
export function useSaveCode() { const fn = useServerFn(F.saveSupportCode); return useM((v: Parameters<typeof fn>[0]["data"]) => fn({ data: v }), ["admin-codes"]); }
export function useArchiveCode() { const fn = useServerFn(F.archiveSupportCode); return useM((id: string) => fn({ data: { id } }), ["admin-codes"]); }
export function useRevokeSupport() { const fn = useServerFn(F.revokeSupport); return useM((v: { workspaceId: string; reason: string }) => fn({ data: v }), ["admin-codes", "admin-accounts"]); }

export async function fileToBase64(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let s = ""; for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}
