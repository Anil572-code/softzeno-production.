import type { SqlTransaction } from './postgres-store';
/** Always use the floor identity and draft envelope, never a mutable display name. Caller owns the transaction. */
export async function legacyDesignWriteEligibility(sql: Pick<SqlTransaction,'$queryRaw'>,businessId:string,outletId:string,areaId:string,archiveOnly=false):Promise<'allowed'|'blocked'> {
 const floors=await sql.$queryRaw<{id:string}[]>`SELECT "id" FROM "FloorArea" WHERE "id"=${areaId} AND "businessId"=${businessId} AND "outletId"=${outletId} FOR UPDATE`;
 if(floors.length!==1||floors[0].id!==areaId)return 'blocked';
 const drafts=await sql.$queryRaw<{businessId:string;outletId:string;native:boolean}[]>`SELECT "businessId","outletId",COALESCE("items"->0->>'kind'='softzeno-native-document-v2',false) AS "native" FROM "TablesCollaborationDraft" WHERE "areaId"=${areaId} FOR UPDATE`;
 if(drafts.length>1||drafts.some(d=>d.businessId!==businessId||d.outletId!==outletId||typeof d.native!=='boolean'))return 'blocked';
 return drafts.some(d=>d.native)&&!archiveOnly?'blocked':'allowed';
}
