// Conversation lease lock (server-only). Guarantees one worker processes a conversation at a time across
// isolates/hosts. Each acquire/renew/release is one short RPC — no transaction or advisory lock is held while
// AI or Meta calls run. The fencing token lets side effects (sending) verify the lease is still ours.
import { LEASE_MAX_WAIT_MS, LEASE_TTL_SECONDS, LeaseBusyError, leaseWaitDelays, renewIntervalMs } from "@/core/concurrency/lease";
import { metric } from "./background.server";

export interface ConversationLease {
  conversationId: string;
  owner: string;
  token: number;
  /** Renews the lease and returns true only if it is still held by us with the same fencing token. */
  confirm(): Promise<boolean>;
}

async function admin() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin; }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function acquireLease(conversationId: string, opts: { maxWaitMs?: number; ttlSeconds?: number } = {}): Promise<ConversationLease> {
  const db = await admin();
  const owner = crypto.randomUUID();
  const ttl = opts.ttlSeconds ?? LEASE_TTL_SECONDS;
  const started = Date.now();
  const delays = [0, ...leaseWaitDelays(opts.maxWaitMs ?? LEASE_MAX_WAIT_MS)];
  for (const d of delays) {
    if (d) await sleep(d);
    const r = await db.rpc("acquire_conversation_lease", { _conv: conversationId, _owner: owner, _ttl_seconds: ttl });
    if (r.error) throw new Error(`تعذر حجز المحادثة: ${r.error.message}`);
    if (r.data != null) {
      const token = Number(r.data);
      metric("lease.acquired", { conversation: conversationId, waitedMs: Date.now() - started });
      return {
        conversationId, owner, token,
        async confirm() {
          const c = await db.rpc("renew_conversation_lease", { _conv: conversationId, _owner: owner, _token: token, _ttl_seconds: ttl });
          return !c.error && c.data === true;
        },
      };
    }
  }
  const waited = Date.now() - started;
  metric("lease.busy", { conversation: conversationId, waitedMs: waited });
  throw new LeaseBusyError(conversationId, waited);
}

export async function releaseLease(lease: ConversationLease) {
  const db = await admin();
  const r = await db.rpc("release_conversation_lease", { _conv: lease.conversationId, _owner: lease.owner, _token: lease.token });
  if (r.error) console.error("lease release failed", r.error.message); // expires on its own after the TTL
}

/** Run `fn` while holding the conversation's lease; renews in the background and always releases. */
export async function withConversationLease<T>(conversationId: string, fn: (lease: ConversationLease) => Promise<T>, opts: { maxWaitMs?: number; ttlSeconds?: number } = {}): Promise<T> {
  const lease = await acquireLease(conversationId, opts);
  const timer = setInterval(() => { void lease.confirm(); }, renewIntervalMs(opts.ttlSeconds ?? LEASE_TTL_SECONDS));
  try { return await fn(lease); }
  finally { clearInterval(timer); await releaseLease(lease); }
}
