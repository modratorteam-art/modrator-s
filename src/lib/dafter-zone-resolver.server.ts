import { resolveDafterZone, type DafterResolvableZone, type DafterZoneLocation } from "@/core/integrations/dafter/zone-resolution";
import { syncDafterDeliveryCatalogForWorkspace } from "@/lib/dafter-delivery-catalog-sync.server";

const CATALOG_SYNC_THROTTLE_MS = 60_000;
const lastCatalogSyncByWorkspace = new Map<string, number>();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function readLocalZones(db: any, workspaceId: string): Promise<DafterResolvableZone[]> {
  const [zonesResult, governoratesResult] = await Promise.all([
    db.from("dafter_delivery_zones")
      .select("dafter_delivery_zone_id,name,is_active,governorate_id")
      .eq("workspace_id", workspaceId).limit(5000),
    db.from("dafter_governorates")
      .select("id,name,is_active")
      .eq("workspace_id", workspaceId).limit(500),
  ]);
  if (zonesResult.error || governoratesResult.error) throw new Error("تعذر قراءة مناطق Dafter تلقائياً");
  const governorates = new Map<string, { name: string; is_active: boolean }>(
    (governoratesResult.data ?? []).map((row: { id: string; name: string; is_active: boolean }) => [row.id, row]),
  );
  return (zonesResult.data ?? []).flatMap((row: {
    dafter_delivery_zone_id: string; name: string; is_active: boolean; governorate_id: string;
  }) => {
    const governorate = governorates.get(row.governorate_id);
    return governorate ? [{ delivery_zone_id: row.dafter_delivery_zone_id, name: row.name, is_active: row.is_active, governorate }] : [];
  });
}

/** Resolves only from the frozen customer address and the workspace's active Dafter catalog. */
export async function resolveDafterOrderZone(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any,
  workspaceId: string,
  userId: string,
  location: DafterZoneLocation,
): Promise<string> {
  let zones = await readLocalZones(db, workspaceId);
  let resolved = resolveDafterZone(zones, location);
  if (!resolved) {
    const now = Date.now();
    const lastSync = lastCatalogSyncByWorkspace.get(workspaceId) ?? 0;
    if (now - lastSync >= CATALOG_SYNC_THROTTLE_MS) {
      lastCatalogSyncByWorkspace.set(workspaceId, now);
      await syncDafterDeliveryCatalogForWorkspace(workspaceId, userId);
      zones = await readLocalZones(db, workspaceId);
      resolved = resolveDafterZone(zones, location);
    }
  }
  if (!resolved) throw new Error("لا توجد منطقة Dafter نشطة لهذه المساحة بعد المزامنة التلقائية");
  return resolved.zoneId;
}
