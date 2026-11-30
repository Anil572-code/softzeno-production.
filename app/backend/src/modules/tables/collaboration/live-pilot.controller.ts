import { Body, Controller, Get, HttpException, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { getRuntimeEnvironment } from '../../../config/environment';
import { Draft, DraftError, Scope, RecordJson, commitOperation, validId, validateItems, validatePatch } from './draft-protocol';
import { lockFloor, openDraft } from './draft-initialization';
import { acquireLease, renewLease, releaseLease, validLeaseToken } from './editor-lease';
import { PostgresDraftStore, SqlClient, SqlTransaction } from './postgres-store';
import { requestScope } from './request-scope';
import { LivePilotHub, LiveEvent, roomKey } from './live-pilot-hub';

const hub=new LivePilotHub();
const selected=(draft:Draft)=>draft.items.find(x=>x.type==='text'&&x.locked!==true);
const pilotView=(draft:Draft)=>{const item=selected(draft);return {id:draft.id,revision:draft.revision,items:item?[item]:[]};};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function exact(v:unknown,keys:string[]):Record<string,unknown>{if(!record(v)||Object.keys(v).length!==keys.length||keys.some(k=>!Object.prototype.hasOwnProperty.call(v,k)))throw new DraftError('INVALID_OPERATION');return v;}
function token(v:unknown):string{if(!validLeaseToken(v))throw new DraftError('INVALID_LEASE');return v;}
function pilotEnabled(){return process.env.SOFTZENO_TABLES_LIVE_PILOT==='true'&&getRuntimeEnvironment().deploymentMode==='local'&&!getRuntimeEnvironment().isPublicDeployment;}
// The pilot is isolated from operational writes. Fail closed when the published layout changes.
async function checkFloor(sql:SqlTransaction,scope:Scope){
  if(!await lockFloor(sql,scope))throw new DraftError('DRAFT_NOT_FOUND');
  const floors=await sql.$queryRaw<{name:string}[]>`SELECT "name" FROM "FloorArea" WHERE "id"=${scope.areaId} AND "businessId"=${scope.businessId} AND "outletId"=${scope.outletId}`;
  if(!floors[0]?.name.startsWith('E5-PILOT'))throw new DraftError('PILOT_FLOOR_REQUIRED');
  const current=await sql.$queryRaw<{id:string;version:number}[]>`SELECT "id", "version" FROM "FloorLayout" WHERE "areaId"=${scope.areaId} AND "businessId"=${scope.businessId} AND "isActive"=true LIMIT 2`;
  if(current.length!==1)throw new DraftError('UNSUPPORTED_SOURCE');
  const drafts=await sql.$queryRaw<{sourceLayoutId:string;sourceVersion:number}[]>`SELECT "sourceLayoutId", "sourceVersion" FROM "TablesCollaborationDraft" WHERE "areaId"=${scope.areaId} AND "businessId"=${scope.businessId} AND "outletId"=${scope.outletId}`;
  if(drafts[0]&&(drafts[0].sourceLayoutId!==current[0].id||drafts[0].sourceVersion!==current[0].version))throw new DraftError('SOURCE_CHANGED');
}
async function readDraft(sql:SqlTransaction,scope:Scope,id:string):Promise<Draft>{
  const rows=await sql.$queryRaw<Draft[]>`SELECT "id", "businessId", "outletId", "areaId", "sourceLayoutId", "sourceVersion", "revision", "items" FROM "TablesCollaborationDraft" WHERE "id"=${id} AND "areaId"=${scope.areaId} AND "businessId"=${scope.businessId} AND "outletId"=${scope.outletId}`;
  if(!rows[0])throw new DraftError('DRAFT_NOT_FOUND');validateItems(rows[0].items,scope.areaId);return rows[0];
}
@ModuleEntitlement(PlatformModuleKey.TABLES)
@Roles('OWNER','MANAGER')
@Permissions('tables.layout.manage')
@UseGuards(JwtAuthGuard,RolesGuard,PermissionsGuard,ModuleEntitlementGuard)
@Controller('tables-live-pilot')
export class TablesLivePilotController {
  constructor(private readonly prisma:PrismaService){}
  private scope(req:Request,areaId:string):Scope{if(!pilotEnabled())throw new HttpException('Local live pilot is disabled.',404);return requestScope({user:req.user,headers:req.headers,query:req.query},areaId);}
  private store(scope:Scope):SqlClient{return {$transaction:fn=>this.prisma.$transaction(async sql=>{await checkFloor(sql,scope);return fn(sql);})};}
  private async handle<T>(fn:()=>Promise<T>):Promise<T>{try{return await fn();}catch(e){if(e instanceof HttpException)throw e;if(!(e instanceof DraftError))throw new HttpException({code:'PILOT_UNAVAILABLE',message:'Live pilot unavailable.'},503);const status=e.code==='INVALID_SCOPE'?403:['DRAFT_NOT_FOUND','PILOT_FLOOR_REQUIRED'].includes(e.code)?404:['EDITOR_BUSY','EDIT_LEASE_REQUIRED','REVISION_CONFLICT','SOURCE_CHANGED','UNSUPPORTED_SOURCE','ITEM_LOCKED','OPERATION_ID_REUSED'].includes(e.code)?409:400;throw new HttpException({code:e.code,message:e.code},status);}}
  @Post(':areaId/open')
  open(@Req() req:Request,@Param('areaId') areaId:string,@Body() body:unknown){return this.handle(async()=>{exact(body,[]);const s=this.scope(req,areaId);return pilotView(await openDraft(this.store(s),s,randomUUID));});}
  @Post(':areaId/:draftId/acquire')
  acquire(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown){return this.handle(async()=>{exact(body,[]);const s=this.scope(req,areaId);return acquireLease(this.store(s),s,draftId,randomUUID);});}
  @Post(':areaId/:draftId/renew')
  renew(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown){return this.handle(async()=>{const s=this.scope(req,areaId);return renewLease(this.store(s),s,draftId,token(exact(body,['leaseToken']).leaseToken));});}
  @Post(':areaId/:draftId/release')
  release(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown){return this.handle(async()=>{const s=this.scope(req,areaId);return releaseLease(this.store(s),s,draftId,token(exact(body,['leaseToken']).leaseToken));});}
  @Post(':areaId/:draftId/preview')
  preview(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown){return this.handle(async()=>{
    const s=this.scope(req,areaId), b=exact(body,['leaseToken','expectedRevision','itemId','patch']), t=token(b.leaseToken);
    if(!validId(draftId)||!validId(b.itemId)||typeof b.expectedRevision!=='number'||!Number.isSafeInteger(b.expectedRevision)||!record(b.patch))throw new DraftError('INVALID_OPERATION');
    const itemId=b.itemId,revision=b.expectedRevision,patch=b.patch;
    const event=await this.store(s).$transaction(async sql=>{
      const rows=await sql.$queryRaw<{id:string}[]>`SELECT "id" FROM "TablesCollaborationDraft" WHERE "id"=${draftId} AND "businessId"=${s.businessId} AND "outletId"=${s.outletId} AND "areaId"=${s.areaId} AND "leaseActorId"=${s.actorId} AND "leaseToken"=${t} AND "leaseExpiresAt">clock_timestamp() FOR UPDATE`;
      if(!rows[0])throw new DraftError('EDIT_LEASE_REQUIRED');const draft=await readDraft(sql,s,draftId);
      if(draft.revision!==revision)throw new DraftError('REVISION_CONFLICT');const item=selected(draft);if(!item||item.id!==itemId)throw new DraftError('ITEM_LOCKED');
      if(Object.keys(patch).some(k=>!['x','y','text'].includes(k)))throw new DraftError('INVALID_PATCH');validatePatch(item.type,patch);
      return {kind:'preview',revision,itemId,patch:patch as RecordJson} as const;
    });return {sent:hub.publish(roomKey(s,draftId),event)};
  });}
  @Post(':areaId/:draftId/commit')
  commit(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown){return this.handle(async()=>{
    const s=this.scope(req,areaId), b=exact(body,['leaseToken','operation']),t=token(b.leaseToken), op=exact(b.operation,['operationId','expectedRevision','itemId','patch']);
    if(!validId(draftId)||!validId(op.itemId)||!record(op.patch)||Object.keys(op.patch).some(k=>!['x','y','text'].includes(k)))throw new DraftError('INVALID_OPERATION');
    const itemId=op.itemId,patch=op.patch as RecordJson,base=this.store(s);
    const scoped:SqlClient={$transaction:fn=>base.$transaction(async sql=>{const d=await readDraft(sql,s,draftId);if(selected(d)?.id!==itemId)throw new DraftError('ITEM_NOT_FOUND');return fn(sql);})};
    const result=await commitOperation(new PostgresDraftStore(scoped,t),s,draftId,op);
    if(!result.duplicate)hub.publish(roomKey(s,draftId),{kind:'commit',revision:result.revision,itemId,patch});return result;
  });}
  @Get(':areaId/:draftId/events')
  async events(@Req() req:Request,@Res() res:Response,@Param('areaId') areaId:string,@Param('draftId') draftId:string){
    const s=await this.handle(async()=>{const scope=this.scope(req,areaId);if(!validId(draftId))throw new DraftError('INVALID_OPERATION');await this.store(scope).$transaction(sql=>readDraft(sql,scope,draftId));return scope;});
    if(res.destroyed)return;
    let unsubscribe:()=>void=()=>{};let timer:ReturnType<typeof setTimeout>|undefined;let heartbeat:ReturnType<typeof setInterval>|undefined;let closed=false;
    const close=()=>{if(closed)return;closed=true;unsubscribe();if(timer)clearTimeout(timer);if(heartbeat)clearInterval(heartbeat);if(!res.writableEnded)res.end();};
    const send=(event:LiveEvent)=>{if(closed)return;try{if(!res.write('data: '+JSON.stringify(event)+'\n\n')&&event.kind!=='snapshot')close();}catch{close();}};
    try{unsubscribe=hub.subscribe(roomKey(s,draftId),send);}catch{throw new HttpException('Too many live pilot connections.',429);}
    res.on('close',close);res.on('error',close);
    try{res.status(200);res.setHeader('Content-Type','text/event-stream; charset=utf-8');res.setHeader('Cache-Control','no-store, no-transform');res.setHeader('X-Accel-Buffering','no');res.flushHeaders();
      timer=setTimeout(close,12000);heartbeat=setInterval(()=>send({kind:'heartbeat'}),4000);
      const d=await this.store(s).$transaction(sql=>readDraft(sql,s,draftId));send({kind:'snapshot',revision:d.revision,items:pilotView(d).items});
    }catch{close();}
  }
}
