import { lockFloor } from './draft-initialization';
import { DraftError, Draft, DraftStore, DraftTransaction, Receipt, Scope } from './draft-protocol';

import { validLeaseToken } from './editor-lease';

/** Structural subset of Prisma's tagged-template API. All interpolations are parameters. */
export interface SqlTransaction {
  $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): Promise<number>;
}
export interface SqlClient {
  $transaction<T>(fn: (tx: SqlTransaction) => Promise<T>): Promise<T>;
}
export class PostgresDraftStore implements DraftStore {
  constructor(private readonly prisma: SqlClient, private readonly leaseToken: string) {
    if (!validLeaseToken(leaseToken)) throw new DraftError('INVALID_LEASE');
  }
  transaction<T>(fn: (tx: DraftTransaction) => Promise<T>): Promise<T> {
    const token = this.leaseToken;
    return this.prisma.$transaction(async sql => fn({
      async lockDraft(scope: Scope, draftId: string) {
        if (!await lockFloor(sql, scope)) return null;
        const rows = await sql.$queryRaw<Draft[]>`
          SELECT d."id", d."businessId", d."outletId", d."areaId", d."sourceLayoutId", d."sourceVersion", d."revision", d."items"
          FROM "TablesCollaborationDraft" d
          WHERE d."id" = ${draftId} AND d."businessId" = ${scope.businessId}
            AND d."outletId" = ${scope.outletId} AND d."areaId" = ${scope.areaId}
          AND d."leaseActorId" = ${scope.actorId} AND d."leaseToken" = ${token}
            AND d."leaseExpiresAt" > clock_timestamp()
          FOR UPDATE OF d`;
        if (!rows[0]) throw new DraftError('EDIT_LEASE_REQUIRED');
        return rows[0];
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
