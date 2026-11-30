import { Draft, DraftError, Scope, validId, validateItems } from './draft-protocol';
import type { SqlClient, SqlTransaction } from './postgres-store';
import { normalizeSoftzenoFloorLayout, layoutItemsFromSoftzenoLayout } from './codec/floor-layout-contract';

export type LayoutSource = { id: string; version: number; layoutJson: unknown; canvasWidth: number; canvasHeight: number; canvasType: string };
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export function verifyScope(scope: Scope): void {
  if (![scope.businessId, scope.outletId, scope.areaId, scope.actorId].every(validId)) throw new DraftError('INVALID_SCOPE');
}
export function hydrateSeed(source: LayoutSource, areaId: string): Draft['items'] {
  if (!validId(source.id) || !validId(areaId) || !Number.isInteger(source.version) || source.version < 1) throw new DraftError('INVALID_SOURCE');
  const raw = source.layoutJson;
  // Only the existing canonical editor document is admitted; no implicit fallback or generated IDs.
  if (!record(raw) || raw.version !== 1 || !record(raw.canvas) || !record(raw.metadata) || raw.metadata.source !== 'softzeno-tables-editor' || !Array.isArray(raw.zones) || !Array.isArray(raw.objects)) throw new DraftError('UNSUPPORTED_SOURCE');
  const all = [...raw.zones, ...raw.objects];
  if (all.length > 2000 || new TextEncoder().encode(JSON.stringify(raw)).length > 8_000_000) throw new DraftError('DRAFT_TOO_LARGE');
  const ids = new Set<string>();
  for (const item of all) {
    if (!record(item) || !validId(item.id) || item.id.length > 80 || ids.has(item.id)) throw new DraftError('INVALID_SOURCE');
    ids.add(item.id);
  }
  // Same codec as the current editor; JSON round-trip drops undefined optional fields.
  const layout = normalizeSoftzenoFloorLayout(raw, {areaId, canvasWidth:source.canvasWidth, canvasHeight:source.canvasHeight, background:source.canvasType});
  const items: unknown = JSON.parse(JSON.stringify(layoutItemsFromSoftzenoLayout(layout, areaId)));
  validateItems(items,areaId);
  if (items.length !== ids.size || items.some(i=>!ids.has(String(i.id)))) throw new DraftError('INVALID_SOURCE');
  return items;
}
export async function lockFloor(sql: SqlTransaction, scope: Scope): Promise<boolean> {
  verifyScope(scope);
  const rows = await sql.$queryRaw<{id:string}[]>`SELECT "id" FROM "FloorArea" WHERE "id" = ${scope.areaId} AND "businessId" = ${scope.businessId} AND "outletId" = ${scope.outletId} AND "isActive" = true FOR UPDATE`;
  return rows.length === 1;
}
export async function openDraft(prisma: SqlClient, scope: Scope, newId: () => string): Promise<Draft> {
  verifyScope(scope);
  return prisma.$transaction(async sql => {
    if (!await lockFloor(sql,scope)) throw new DraftError('DRAFT_NOT_FOUND');
    const existing = await sql.$queryRaw<Draft[]>`SELECT "id", "businessId", "outletId", "areaId", "sourceLayoutId", "sourceVersion", "revision", "items" FROM "TablesCollaborationDraft" WHERE "areaId" = ${scope.areaId} AND "businessId" = ${scope.businessId} AND "outletId" = ${scope.outletId} FOR UPDATE`;
    if (existing[0]) { validateItems(existing[0].items,scope.areaId); return existing[0]; }
    const sources = await sql.$queryRaw<LayoutSource[]>`SELECT "id", "version", "layoutJson", "canvasWidth", "canvasHeight", "canvasType" FROM "FloorLayout" WHERE "businessId" = ${scope.businessId} AND "areaId" = ${scope.areaId} AND "isActive" = true ORDER BY "updatedAt" DESC, "id" ASC LIMIT 2`;
    if (sources.length !== 1) throw new DraftError('UNSUPPORTED_SOURCE');
    const source = sources[0], items = hydrateSeed(source,scope.areaId), id = newId();
    if (!validId(id)) throw new DraftError('INVALID_DRAFT_ID');
    const draft: Draft = {id,businessId:scope.businessId,outletId:scope.outletId,areaId:scope.areaId,sourceLayoutId:source.id,sourceVersion:source.version,revision:0,items};
    const count = await sql.$executeRaw`INSERT INTO "TablesCollaborationDraft" ("id", "businessId", "outletId", "areaId", "sourceLayoutId", "sourceVersion", "revision", "items") VALUES (${id}, ${scope.businessId}, ${scope.outletId}, ${scope.areaId}, ${source.id}, ${source.version}, ${0}, ${JSON.stringify(items)}::jsonb)`;
    if (count !== 1) throw new DraftError('DRAFT_CREATE_FAILED');
    return draft;
  });
}
