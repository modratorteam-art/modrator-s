// Event-driven maintenance (no scheduler): runs after any data change on either side — inbound
// channel/Dafter webhooks and our own order saves — to drain due webhook rows, pixel events and the
// Dafter outbox (retries included). Throttled per server instance so bursts of events share one sweep.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const MIN_GAP_MS = 2_500;
let lastRun = 0;
let running: Promise<unknown> | null = null;

export async function runEventMaintenance(
  db: SupabaseClient<Database>,
  opts: { force?: boolean } = {},
) {
  const now = Date.now();
  if (running) return running;
  if (!opts.force && now - lastRun < MIN_GAP_MS) return { skipped: "throttled" };
  lastRun = now;
  running = (async () => {
    const { recoverDue } = await import("./channels.server");
    const { dispatchPixelEvents } = await import("./pixel.server");
    const { processDafterOutboxBatch } = await import("./dafter-sync.server");
    const { processDafterProductOutboxBatch } = await import("./dafter-product-sync.server");
    const log = (label: string) => (e: unknown) => {
      console.error(`${label} sweep failed`, e instanceof Error ? e.message : e);
      return null;
    };
    const recovered = await recoverDue(db as never, 25).catch(log("recovery"));
    const pixel = await dispatchPixelEvents(db as never, { limit: 100 }).catch(log("pixel"));
    const dafter = await processDafterOutboxBatch(db as never, 25).catch((error) => {
      log("Dafter outbox")(error);
      return { claimed: 0, sent: 0, failed: 0 };
    });
    const dafterProducts = await processDafterProductOutboxBatch(db as never, 25).catch((error) => {
      log("Dafter product outbox")(error);
      return { claimed: 0, sent: 0, failed: 0 };
    });
    return { checkedAt: new Date().toISOString(), recovered, pixel, dafter, dafterProducts };
  })().finally(() => {
    running = null;
  });
  return running;
}
