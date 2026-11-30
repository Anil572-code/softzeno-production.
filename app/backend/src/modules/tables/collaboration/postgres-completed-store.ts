import { lockFloor } from './draft-initialization';
import { DraftError, Draft, DraftStore, DraftTransaction, Receipt, Scope } from './draft-protocol';


import type { SqlClient } from './postgres-store';
/** Staged adapter: do not expose until legacy writes and pilot activation are mutually excluded. */
export class PostgresCompletedOperationStore implements DraftStore {
  constructor(private readonly prisma: SqlClient) {}
  transaction<T>(fn: (tx: DraftTransaction) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(async sql => fn({
      async lockDraft(scope: Scope, draftId: string) {
        if (!await lockFloor(sql, scope)) return null;
        const rows = await sql.$queryRaw<(Draft & {leaseActive:boolean})[]>`
          SELECT d."id", d."businessId", d."outletId", d."areaId", d."sourceLayoutId", d."sourceVersion", d."revision", d."items", COALESCE(d."leaseExpiresAt" > clock_timestamp(), false) AS "leaseActive"
          FROM "TablesCollaborationDraft" d
          WHERE d."id" = ${draftId} AND d."businessId" = ${scope.businessId}
            AND d."outletId" = ${scope.outletId} AND d."areaId" = ${scope.areaId}
          FOR UPDATE OF d`;
        if (!rows[0]) return null;
        // Prevent mixing legacy pilot lease writes with completed-action writes during migration.
        if (rows[0].leaseActive) throw new DraftError('LEGACY_LEASE_ACTIVE');
        const sources=await sql.$queryRaw<{id:string;version:number}[]>`
          SELECT "id", "version" FROM "FloorLayout" WHERE "areaId"=${scope.areaId}
            AND "businessId"=${scope.businessId} AND "isActive"=true LIMIT 2`;
        if(sources.length!==1 || sources[0].id!==rows[0].sourceLayoutId || sources[0].version!==rows[0].sourceVersion) throw new DraftError('SOURCE_CHANGED');
        const {leaseActive: _leaseActive,...draft}=rows[0];
        return draft;
      },
      async findReceipt(draftId, actorId, operationId) {
        const rows = await sql.$queryRaw<Receipt[]>`
          SELECT "actorId", "operationId", "requestKey", "revision"
          FROM "TablesCollaborationOperation"
          WHERE "draftId" = ${draftId} AND "actorId" = ${actorId} AND "operationId" = ${operationId}`;
        return rows[0] ?? null;
      },
      async writeDraft(draft, expectedRevision) {
        return (await sql.$executeRaw`
          UPDATE "TablesCollaborationDraft" SET "items" = ${JSON.stringify(draft.items)}::jsonb,
            "revision" = ${draft.revision}, "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${draft.id} AND "businessId" = ${draft.businessId}
            AND "outletId" = ${draft.outletId} AND "areaId" = ${draft.areaId} AND "revision" = ${expectedRevision}`) === 1;
      },
      async insertReceipt(draftId, receipt) {
        await sql.$executeRaw`
          INSERT INTO "TablesCollaborationOperation" ("draftId", "actorId", "operationId", "requestKey", "revision")
          VALUES (${draftId}, ${receipt.actorId}, ${receipt.operationId}, ${receipt.requestKey}, ${receipt.revision})`;
      },
    }));
  }
}
