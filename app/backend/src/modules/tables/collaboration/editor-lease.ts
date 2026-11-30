import { DraftError, Scope, validId } from './draft-protocol';
import { lockFloor } from './draft-initialization';
import type { SqlClient } from './postgres-store';

// One active session per floor/draft. Separate tabs never share ownership by actor ID alone.
export const LEASE_SECONDS = 30;
export const validLeaseToken = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value);
export type LeaseResult = { leaseToken: string; revision: number; expiresAt: Date };
export async function acquireLease(prisma: SqlClient, scope: Scope, draftId: string, newToken: () => string): Promise<LeaseResult> {
  if (!validId(draftId)) throw new DraftError('INVALID_OPERATION');
  const token = newToken();
  if (!validLeaseToken(token)) throw new DraftError('INVALID_LEASE');
  return prisma.$transaction(async sql => {
    if (!await lockFloor(sql,scope)) throw new DraftError('DRAFT_NOT_FOUND');
    const rows = await sql.$queryRaw<{revision:number;expiresAt:Date}[]>`
      UPDATE "TablesCollaborationDraft" SET "leaseActorId" = ${scope.actorId}, "leaseToken" = ${token},
        "leaseExpiresAt" = clock_timestamp() + (${LEASE_SECONDS} * interval '1 second')
      WHERE "id" = ${draftId} AND "businessId" = ${scope.businessId} AND "outletId" = ${scope.outletId} AND "areaId" = ${scope.areaId}
        AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= clock_timestamp())
      RETURNING "revision", "leaseExpiresAt" AS "expiresAt"`;
    if (!rows[0]) throw new DraftError('EDITOR_BUSY');
    return {leaseToken:token,...rows[0]};
  });
}
export async function renewLease(prisma: SqlClient, scope: Scope, draftId: string, token: unknown): Promise<LeaseResult> {
  if (!validId(draftId) || !validLeaseToken(token)) throw new DraftError('INVALID_LEASE');
  return prisma.$transaction(async sql => {
    if (!await lockFloor(sql,scope)) throw new DraftError('DRAFT_NOT_FOUND');
    const rows = await sql.$queryRaw<{revision:number;expiresAt:Date}[]>`
      UPDATE "TablesCollaborationDraft" SET "leaseExpiresAt" = clock_timestamp() + (${LEASE_SECONDS} * interval '1 second')
      WHERE "id" = ${draftId} AND "businessId" = ${scope.businessId} AND "outletId" = ${scope.outletId} AND "areaId" = ${scope.areaId}
        AND "leaseActorId" = ${scope.actorId} AND "leaseToken" = ${token} AND "leaseExpiresAt" > clock_timestamp()
      RETURNING "revision", "leaseExpiresAt" AS "expiresAt"`;
    if (!rows[0]) throw new DraftError('EDIT_LEASE_REQUIRED');
    return {leaseToken:token,...rows[0]};
  });
}
export async function releaseLease(prisma: SqlClient, scope: Scope, draftId: string, token: unknown): Promise<{released:boolean}> {
  if (!validId(draftId) || !validLeaseToken(token)) throw new DraftError('INVALID_LEASE');
  return prisma.$transaction(async sql => {
    if (!await lockFloor(sql,scope)) throw new DraftError('DRAFT_NOT_FOUND');
    const n = await sql.$executeRaw`
      UPDATE "TablesCollaborationDraft" SET "leaseActorId" = NULL, "leaseToken" = NULL, "leaseExpiresAt" = NULL
      WHERE "id" = ${draftId} AND "businessId" = ${scope.businessId} AND "outletId" = ${scope.outletId} AND "areaId" = ${scope.areaId}
        AND "leaseActorId" = ${scope.actorId} AND "leaseToken" = ${token}`;
    return {released:n === 1};
  });
}
