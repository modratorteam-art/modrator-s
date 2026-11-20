// Post-ACK execution and lightweight timing metrics (server-only).
// Cloudflare keeps the invocation alive for work registered via waitUntil; without it the task runs inline,
// which is the previous behaviour. Durability never depends on this: the event row is stored before the ACK
// and the scheduled recovery reprocesses anything left pending.
type WithWaitUntil = Request & { waitUntil?: (p: Promise<unknown>) => void };

export function metric(name: string, fields: Record<string, unknown>) {
  console.info(JSON.stringify({ metric: name, at: new Date().toISOString(), ...fields }));
}

export async function afterResponse(request: Request, label: string, task: () => Promise<unknown>): Promise<"deferred" | "inline"> {
  const started = Date.now();
  const run = task()
    .then(() => metric(label, { ok: true, ms: Date.now() - started }))
    .catch((e) => { metric(label, { ok: false, ms: Date.now() - started, error: e instanceof Error ? e.message.slice(0, 300) : String(e) }); });
  const wait = (request as WithWaitUntil).waitUntil;
  if (typeof wait === "function") { wait(run); return "deferred"; }
  await run;
  return "inline";
}
