import { DraftError, Scope, validId } from './draft-protocol';
import { FullDocument, FullDocumentSource, seedFullDocument } from './full-document';
import type { SqlClient } from './postgres-store';

export type SnapshotRow = FullDocumentSource & { layoutCount:number; legacyDraftCount:number; legacyHasEdits:boolean; legacyLeaseActive:boolean };
/** Read-only, consistent statement snapshot. Caller must authorize existing tables permission and outlet. Not a route. */
export async function readFullDocumentSource(prisma:SqlClient,scope:Scope):Promise<FullDocument> {
 const row=await readPublicationSource(prisma,scope);
 if(row.legacyLeaseActive)throw new DraftError('LEGACY_LEASE_ACTIVE');
 if(row.legacyDraftCount>1||row.legacyHasEdits)throw new DraftError('LEGACY_DRAFT_RECONCILIATION_REQUIRED');
 return seedFullDocument(scope,row);
}
/** Raw source read for a locked, already-authorized existing draft. Does not seed or mutate. */
export async function readPublicationSource(prisma:SqlClient,scope:Scope):Promise<SnapshotRow> {
 if(![scope.businessId,scope.outletId,scope.areaId,scope.actorId].every(validId))throw new DraftError('INVALID_SCOPE');
 return prisma.$transaction(async sql=>{
  const rows=await sql.$queryRaw<SnapshotRow[]>`
   SELECT jsonb_build_object('id',a."id",'businessId',a."businessId",'outletId',a."outletId",'canvasWidth',a."canvasWidth",'canvasHeight',a."canvasHeight",'canvasSize',a."canvasSize",'layoutObjects',a."layoutObjects") AS "area",
    (SELECT to_jsonb(l) FROM (SELECT "id","version","canvasWidth","canvasHeight","canvasType","layoutJson" FROM "FloorLayout" WHERE "areaId"=a."id" AND "businessId"=a."businessId" AND "isActive"=true ORDER BY "id" LIMIT 1) l) AS "layout",
    (SELECT count(*)::int FROM "FloorLayout" WHERE "areaId"=a."id" AND "businessId"=a."businessId" AND "isActive"=true) AS "layoutCount",
    (SELECT count(*)::int FROM "TablesCollaborationDraft" WHERE "areaId"=a."id") AS "legacyDraftCount",
    EXISTS(SELECT 1 FROM "TablesCollaborationDraft" d WHERE d."areaId"=a."id" AND (d."businessId"<>a."businessId" OR d."outletId"<>a."outletId" OR d."revision"<>0 OR EXISTS(SELECT 1 FROM "TablesCollaborationOperation" o WHERE o."draftId"=d."id"))) AS "legacyHasEdits",
    EXISTS(SELECT 1 FROM "TablesCollaborationDraft" d WHERE d."areaId"=a."id" AND d."leaseExpiresAt">clock_timestamp()) AS "legacyLeaseActive",
    COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t."id") FROM (SELECT "id","businessId","outletId","areaId","name","seats","capacity","shape","x","y","width","height","rotation","opacity" FROM "RestaurantTable" WHERE "areaId"=a."id" AND "businessId"=a."businessId" AND "outletId"=a."outletId" ORDER BY "id" LIMIT 2001) t),'[]'::jsonb) AS "tables"
   FROM "FloorArea" a WHERE a."id"=${scope.areaId} AND a."businessId"=${scope.businessId} AND a."outletId"=${scope.outletId} AND a."isActive"=true`;
  if(rows.length!==1)throw new DraftError('DRAFT_NOT_FOUND');const row=rows[0];
  if(row.layoutCount>1||row.layoutCount!==(row.layout?1:0))throw new DraftError('UNSUPPORTED_SOURCE');
  return row;
 });
}
