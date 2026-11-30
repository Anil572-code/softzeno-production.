import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { PlatformModuleKey, Prisma } from '@prisma/client';
import { createHash } from 'node:crypto';
import { SubscriptionPolicyService } from '../../subscriptions/subscription-policy.service';
import { inventoryTotalCost } from '../../../common/utils/inventory-costing.util';

// Prospective declaration and fulfillment evidence only. Not a receipt or accounting authority.
const DECLARATION = 'SealedMerchandiseDeclaration';
const FULFILLMENT = 'SealedMerchandiseFulfillment';
const CAP = 500;
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const object = (value: Prisma.JsonValue | null): Prisma.JsonObject | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Prisma.JsonObject : null;
const validId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/.test(value);

export function normalizeSealedDeclaration(body: unknown) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('Declaration object required.');
  const x = body as Record<string, unknown>;
  if (Object.keys(x).some(k=>!['requestId','enabled','inventoryItemId','productCode','reason'].includes(k)) || !validId(x.requestId) || typeof x.enabled !== 'boolean' || !validId(x.inventoryItemId) || typeof x.productCode !== 'string' || !/^[A-Za-z0-9_.:/-]{1,100}$/.test(x.productCode) || typeof x.reason !== 'string' || x.reason.trim().length < 10 || x.reason.trim().length > 500) throw new BadRequestException('Explicit declaration, product code, stock item and reason (10–500 characters) required.');
  return {requestId:x.requestId,enabled:x.enabled,inventoryItemId:x.inventoryItemId,productCode:x.productCode,reason:x.reason.trim()};
}

// Requiring a single active 1:1 recipe mapping, COUNT unit and explicitly classified,
// batch-tracked merchandise is deliberately conservative. A recipe by itself is NOT proof.
async function exactMapping(tx: Prisma.TransactionClient,businessId:string,menuItemId:string,itemId:string) {
  const menu = await tx.menuItem.findFirst({where:{id:menuItemId,businessId,isDeleted:false},select:{id:true,name:true}});
  const stock = await tx.inventoryItem.findFirst({where:{id:itemId,businessId,isActive:true,isTrashed:false,classification:'MERCHANDISE',batchTracking:true},include:{stockUnit:true}});
  const recipe = await tx.inventoryRecipeIngredient.findMany({where:{businessId,menuItemId,isActive:true},take:2});
  if (!menu || !stock?.stockUnit || stock.stockUnit.businessId !== businessId || !stock.stockUnit.isActive || stock.stockUnit.isTrashed || stock.stockUnit.dimension !== 'COUNT' || recipe.length!==1 || recipe[0].inventoryItemId!==stock.id || !recipe[0].quantity.eq(1) || !recipe[0].wastePercent.eq(0) || recipe[0].unit.trim().toLowerCase()!==stock.stockUnit.value.trim().toLowerCase()) return null;
  return {menu,stock,unit:stock.stockUnit,recipe:recipe[0]};
}

export async function declareSealedMerchandise(tx:Prisma.TransactionClient,policy:SubscriptionPolicyService,businessId:string,outletId:string,userId:string,menuItemId:string,body:unknown) {
  const input=normalizeSealedDeclaration(body);
  if (![businessId,outletId,userId,menuItemId].every(validId)) throw new BadRequestException('Invalid declaration scope.');
  await tx.$queryRaw`SELECT id FROM "User" WHERE id=${userId} AND "businessId"=${businessId} FOR SHARE`;
  const actor=await tx.user.findFirst({where:{id:userId,businessId,status:'ACTIVE',role:'OWNER'},select:{id:true,name:true}});
  const outlet=await tx.outlet.findFirst({where:{id:outletId,businessId,status:'ACTIVE'},select:{id:true}});
  if (!actor||!outlet) throw new ForbiddenException('Only the active business owner may declare sealed merchandise for an active outlet.');
  await policy.assertModuleOperationalAccess(businessId,PlatformModuleKey.INVENTORY,outletId,tx);
  // A stable per-scope lock serializes declarations, including conflicting retries.
  const key='sealed-declaration:'+digest({businessId,outletId,menuItemId});
  const eventId='smd_'+digest({businessId,requestId:input.requestId});
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${eventId},0))`;
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${key},0))`;
  const fingerprint=digest({businessId,outletId,userId,menuItemId,...input});
  const prior=await tx.inventoryAuditEvent.findUnique({where:{id:eventId}});
  if(prior){if(prior.businessId!==businessId||prior.outletId!==outletId||prior.entityType!==DECLARATION||prior.entityId!==menuItemId||object(prior.metadata)?.fingerprint!==fingerprint)throw new ConflictException('Declaration request identity already used.');return {eventId,replay:true,stockRestorationEnabled:false};}
  const menu=await tx.menuItem.findFirst({where:{id:menuItemId,businessId},select:{id:true}});
  if(!menu)throw new NotFoundException('Menu product not found.');
  const mapping=input.enabled?await exactMapping(tx,businessId,menuItemId,input.inventoryItemId):null;
  if(input.enabled&&!mapping)throw new ConflictException('A single active 1:1 COUNT-unit, zero-waste, batch-tracked merchandise mapping is required.');
  const rows=await tx.inventoryAuditEvent.findMany({where:{businessId,outletId,entityType:DECLARATION,entityId:menuItemId},orderBy:[{createdAt:'desc'},{id:'desc'}],take:2});
  if(rows.length&&rows[0].createdAt.getTime()>=Date.now())throw new ConflictException('Concurrent declaration; retry with the same request ID.');
  await tx.inventoryAuditEvent.create({data:{id:eventId,businessId,outletId,entityType:DECLARATION,entityId:menuItemId,action:input.enabled?'DECLARED':'REVOKED',reason:input.reason,actorUserId:actor.id,actorName:actor.name,createdAt:new Date(),metadata:{schemaVersion:1,fingerprint,requestId:input.requestId,enabled:input.enabled,menuItemId,inventoryItemId:input.inventoryItemId,stockUnitId:mapping?.unit.id??null,recipeId:mapping?.recipe.id??null,productCode:input.productCode,attestation:'OWNER_DECLARED_FACTORY_SEALED_ONE_STOCK_UNIT_PER_SALE',stockEffect:false,financeEffect:false}}});
  return {eventId,replay:false,stockRestorationEnabled:false};
}

// Internal hook, called only within original canonical final-invoice consumption.
// No backfill endpoint. No changes to existing consumption grouping or amounts.
export async function captureSealedFulfillment(tx:Prisma.TransactionClient,businessId:string,orderId:string,invoiceId:string,documentId:string,userId:string) {
  const invoice=await tx.taxInvoice.findFirst({where:{id:invoiceId,businessId,orderId,status:'FINALIZED'},include:{businessDay:{select:{businessId:true,outletId:true}},items:{take:CAP+1}}});
  if(!invoice||invoice.businessDay?.businessId!==businessId||!invoice.businessDay.outletId||invoice.items.length>CAP)return;
  const outletId=invoice.businessDay.outletId;
  const ids=[...new Set(invoice.items.flatMap(i=>i.menuItemId?[i.menuItemId]:[]))];
  if(!ids.length)return;
  const declared=await tx.inventoryAuditEvent.findFirst({where:{businessId,outletId,entityType:DECLARATION,entityId:{in:ids}},select:{id:true}});
  if(!declared)return;
  for(const line of invoice.items){
    if(!line.menuItemId||!line.orderItemId||line.quantity<1||invoice.items.filter(i=>i.orderItemId===line.orderItemId).length!==1)continue;
    const orderLine=await tx.orderItem.findFirst({where:{id:line.orderItemId,businessId,orderId,menuItemId:line.menuItemId},select:{quantity:true,createdAt:true}});
    if(!orderLine||orderLine.quantity!==line.quantity)continue;
    const declarations=await tx.inventoryAuditEvent.findMany({where:{businessId,outletId,entityType:DECLARATION,entityId:line.menuItemId},orderBy:[{createdAt:'desc'},{id:'desc'}],take:2});
    const declaration=declarations[0];const d=object(declaration?.metadata??null);
    if(!declaration||declaration.action!=='DECLARED'||!d||d.schemaVersion!==1||d.enabled!==true||d.menuItemId!==line.menuItemId||d.attestation!=='OWNER_DECLARED_FACTORY_SEALED_ONE_STOCK_UNIT_PER_SALE'||!validId(d.inventoryItemId)||!validId(d.stockUnitId)||!validId(d.recipeId)||typeof d.productCode!=='string'||declaration.createdAt>=orderLine.createdAt||(declarations.length>1&&declarations[1].createdAt.getTime()===declaration.createdAt.getTime()))continue;
    const mapping=await exactMapping(tx,businessId,line.menuItemId,d.inventoryItemId);
    if(!mapping||mapping.unit.id!==d.stockUnitId||mapping.recipe.id!==d.recipeId)continue;
    const reservations=await tx.inventoryStockReservation.findMany({where:{businessId,orderId,orderItemId:line.orderItemId},take:2});
    if(reservations.length!==1)continue;
    const r=reservations[0];
    if(r.status!=='CONSUMED'||r.menuItemId!==line.menuItemId||r.inventoryItemId!==d.inventoryItemId||r.unitId!==d.stockUnitId||!r.quantity.eq(line.quantity)||!r.consumedMovementId||!r.locationId)continue;
    const consumers=await tx.inventoryStockReservation.findMany({where:{consumedMovementId:r.consumedMovementId},select:{id:true},take:2});
    if(consumers.length!==1||consumers[0].id!==r.id)continue;
    const m=await tx.inventoryStockMovement.findFirst({where:{id:r.consumedMovementId,businessId,itemId:r.inventoryItemId,locationId:r.locationId,stockUnitId:r.unitId,actionType:'SALE_CONSUMPTION',movementKind:'CONSUMPTION',referenceType:'FINAL_TAX_INVOICE_RECIPE_CONSUMPTION',referenceId:invoiceId,reversalOfMovementId:null,reversalMovement:null,location:{businessId,outletId,isActive:true,isTrashed:false},documentLine:{documentId,document:{businessId,status:'POSTED',documentType:'CONSUMPTION',referenceType:'FINAL_TAX_INVOICE',referenceId:invoiceId}}},include:{batchAllocations:{take:2,include:{batch:true}}}});
    if(!m||!m.quantity.eq(line.quantity)||!m.batchId||m.batchAllocations.length!==1)continue;
    const a=m.batchAllocations[0],b=a.batch;
    if(a.batchId!==m.batchId||b.businessId!==businessId||b.itemId!==r.inventoryItemId||b.locationId!==r.locationId||!b.batchNo?.trim()||!a.quantity.eq(m.quantity)||!a.unitCost.gt(0)||!a.totalCost.eq(m.totalCost)||!inventoryTotalCost(a.quantity,a.unitCost).eq(a.totalCost)||(mapping.stock.expiryTracking&&!b.expiryDate))continue;
    const data={schemaVersion:1,invoiceId,invoiceItemId:line.id,orderId,orderItemId:line.orderItemId,menuItemId:line.menuItemId,inventoryItemId:r.inventoryItemId,stockUnitId:r.unitId,locationId:r.locationId,documentId,movementId:m.id,reservationId:r.id,batchId:b.id,batchNo:b.batchNo,expiryAtSale:b.expiryDate?.toISOString()??null,expiryTracking:mapping.stock.expiryTracking,quantity:line.quantity,historicalUnitCost:a.unitCost.toString(),historicalCost:a.totalCost.toString(),declarationId:declaration.id,productCode:d.productCode,identity:'OWNER_DECLARATION_AND_EXCLUSIVE_SINGLE_LOT_AT_ORIGINAL_SALE',returnInspection:'NOT_PERFORMED',stockEffect:false,financeEffect:false};
    await tx.inventoryAuditEvent.create({data:{id:'smf_'+digest({businessId,invoiceItemId:line.id}),businessId,outletId,locationId:r.locationId,entityType:FULFILLMENT,entityId:line.id,action:'CAPTURED_AT_FINAL_CONSUMPTION',actorUserId:userId,metadata:data}});
  }
}

// This historical snapshot is not an authorization to restore. It must agree
// with the independent R2A historical movement proof before being shown.
export async function readSealedFulfillment(tx:Prisma.TransactionClient,ctx:{businessId:string;outletId:string;invoiceId:string;orderId:string;orderItemId:string|null;menuItemId:string|null;invoiceItemId?:string},stock:Array<{movementId:string;documentId:string;itemId:string;locationId:string;stockUnitId:string;quantity:string;historicalCost:string;allocations:Array<{batchId:string;quantity:string;historicalUnitCost:string;historicalCost:string}>}>) {
  if(!ctx.invoiceItemId||stock.length!==1)return null;
  const m=stock[0];if(m.allocations.length!==1)return null;const a=m.allocations[0];
  const row=await tx.inventoryAuditEvent.findUnique({where:{id:'smf_'+digest({businessId:ctx.businessId,invoiceItemId:ctx.invoiceItemId})}});
  const d=object(row?.metadata??null);
  if(!row||row.businessId!==ctx.businessId||row.outletId!==ctx.outletId||row.entityType!==FULFILLMENT||row.entityId!==ctx.invoiceItemId||row.action!=='CAPTURED_AT_FINAL_CONSUMPTION'||!d||d.schemaVersion!==1||d.invoiceId!==ctx.invoiceId||d.invoiceItemId!==ctx.invoiceItemId||d.orderId!==ctx.orderId||d.orderItemId!==ctx.orderItemId||d.menuItemId!==ctx.menuItemId||d.inventoryItemId!==m.itemId||d.locationId!==m.locationId||d.stockUnitId!==m.stockUnitId||d.documentId!==m.documentId||d.movementId!==m.movementId||d.batchId!==a.batchId||typeof d.quantity!=='number'||!Number.isSafeInteger(d.quantity)||d.quantity<1||String(d.quantity)!==m.quantity||d.historicalUnitCost!==a.historicalUnitCost||d.historicalCost!==m.historicalCost||!validId(d.declarationId)||d.identity!=='OWNER_DECLARATION_AND_EXCLUSIVE_SINGLE_LOT_AT_ORIGINAL_SALE'||d.returnInspection!=='NOT_PERFORMED'||d.stockEffect!==false||d.financeEffect!==false)return null;
  const declaration=await tx.inventoryAuditEvent.findUnique({where:{id:d.declarationId}});const dec=object(declaration?.metadata??null);
  if(!declaration||declaration.businessId!==ctx.businessId||declaration.outletId!==ctx.outletId||declaration.entityType!==DECLARATION||declaration.entityId!==ctx.menuItemId||declaration.action!=='DECLARED'||!dec||dec.enabled!==true||dec.inventoryItemId!==m.itemId||dec.stockUnitId!==m.stockUnitId||dec.productCode!==d.productCode||declaration.createdAt>=row.createdAt)return null;
  return {evidenceId:row.id,...d};
}
