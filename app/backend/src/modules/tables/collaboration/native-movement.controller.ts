import { Body, Controller, Get, HttpException, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { PlatformModuleKey, Prisma } from '@prisma/client';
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
import { DraftError, Scope, validId } from './draft-protocol';
import { FullDocumentStore } from './full-document-store';
import { assertMovementOperation, movementView } from './native-movement-contract';
import { requestScope } from './request-scope';
import { roomKey } from './live-pilot-hub';
import type { SqlClient } from './postgres-store';
const rooms=new Map<string,Set<(revision:number,generationChanged?:boolean)=>void>>();let connections=0;
const enabled=()=>getRuntimeEnvironment().deploymentMode==='local'&&!getRuntimeEnvironment().isPublicDeployment;
@ModuleEntitlement(PlatformModuleKey.TABLES)
@Roles('OWNER','MANAGER')
@Permissions('tables.layout.manage')
@UseGuards(JwtAuthGuard,RolesGuard,PermissionsGuard,ModuleEntitlementGuard)
@Controller('tables-native-design-v10')
export class TablesNativeMovementController {
 constructor(private readonly prisma:PrismaService){}
 private scope(req:Request,areaId:string,requireLocal=true):Scope{const s=requestScope({user:req.user,headers:req.headers,query:req.query},areaId);if(requireLocal&&!enabled())throw new HttpException('Draft editing is not enabled for this deployment.',403);return s;}
 private store(_s:Scope){const sql:SqlClient={$transaction:fn=>this.prisma.$transaction(async tx=>fn(tx),{isolationLevel:Prisma.TransactionIsolationLevel.Serializable})};return new FullDocumentStore(sql);}
 private async handle<T>(fn:()=>Promise<T>):Promise<T>{try{return await fn();}catch(e){if(e instanceof HttpException)throw e;if(!(e instanceof DraftError))throw new HttpException({code:'TEMPORARY_UNAVAILABLE',message:'Native synchronization unavailable.'},503);const status=e.code==='INVALID_SCOPE'?403:['DRAFT_NOT_FOUND'].includes(e.code)?404:['SOURCE_CHANGED','PROPERTY_CONFLICT','REVISION_CONFLICT','LEGACY_LEASE_ACTIVE','LEGACY_DRAFT_RECONCILIATION_REQUIRED','OPERATION_ID_REUSED','PUBLISHED_SOURCE_REQUIRED','ITEM_LOCKED','DRAFT_SCOPE_CONFLICT','PUBLICATION_OPERATIONAL_DEPENDENCY','PUBLICATION_PROJECTION_BLOCKED','PUBLICATION_SOURCE_LOSS','PUBLICATION_RECEIPT_CONFLICT'].includes(e.code)?409:400;throw new HttpException({code:e.code,message:e.code},status);}}
 @Get(':areaId/activation')
 activation(@Req() req:Request,@Param('areaId') areaId:string){return this.handle(()=>{const s=this.scope(req,areaId,false);return this.store(s).activation(s,enabled());});}
 @Post(':areaId/activate')
 activate(@Req() req:Request,@Param('areaId') areaId:string,@Body() body:unknown){return this.handle(()=>{const s=this.scope(req,areaId);return this.store(s).activate(s,body,randomUUID);});}
 @Post(':areaId/open')
 open(@Req() req:Request,@Param('areaId') areaId:string,@Body() body:unknown){return this.handle(async()=>{if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length)throw new DraftError('INVALID_OPERATION');const s=this.scope(req,areaId);return {...movementView(await this.store(s).open(s,randomUUID)),businessId:s.businessId,outletId:s.outletId,actorId:s.actorId};});}
 private async read(s:Scope,id:string){if(!validId(id))throw new DraftError('INVALID_OPERATION');const d=await this.store(s).open(s,()=>{throw new DraftError('DRAFT_NOT_FOUND');});if(d.draftId!==id)throw new DraftError('DRAFT_NOT_FOUND');return movementView(d);}
 @Get(':areaId/:draftId/state')
 state(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') id:string){return this.handle(()=>this.read(this.scope(req,areaId),id));}
 @Post(':areaId/:draftId/publish-preview')
 preview(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') id:string,@Body() body:unknown){return this.handle(()=>{const s=this.scope(req,areaId);return this.store(s).preview(s,id,body);});}
 @Post(':areaId/:draftId/publish')
 publish(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') id:string,@Body() body:unknown){return this.handle(async()=>{const s=this.scope(req,areaId);const result=await this.store(s).publish(s,id,body,randomUUID);for(const sink of [...(rooms.get(roomKey(s,id))??[])])try{sink(result.revision,true);}catch{/* stream cleans itself */}return result;});}
 @Post(':areaId/:draftId/commit')
 commit(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') id:string,@Body() body:unknown){return this.handle(async()=>{const s=this.scope(req,areaId);assertMovementOperation(body);const result=await this.store(s).commit(s,id,body);for(const sink of [...(rooms.get(roomKey(s,id))??[])])try{sink(result.revision);}catch{/* stream cleans itself */}return result;});}
 @Get(':areaId/:draftId/events')
 async events(@Req() req:Request,@Res() res:Response,@Param('areaId') areaId:string,@Param('draftId') id:string){
  const s=await this.handle(async()=>{const scope=this.scope(req,areaId);await this.read(scope,id);return scope;});
  if(res.destroyed)return;const key=roomKey(s,id);let room=rooms.get(key);if(connections>=64||(room?.size??0)>=8)throw new HttpException('Too many streams.',429);if(!room){room=new Set();rooms.set(key,room);}const active=room;
  let closed=false;let timer:ReturnType<typeof setTimeout>|undefined;let heartbeat:ReturnType<typeof setInterval>|undefined;
  const close=()=>{if(closed)return;closed=true;active.delete(send);connections--;if(!active.size)rooms.delete(key);if(timer)clearTimeout(timer);if(heartbeat)clearInterval(heartbeat);if(!res.writableEnded)res.end();};
  const send=(revision:number,generationChanged=false)=>{if(closed)return;try{if(!res.write('data: '+JSON.stringify(generationChanged?{revision,generationChanged:true}:{revision})+'\n\n'))close();else if(generationChanged)close();}catch{close();}};
  active.add(send);connections++;res.on('close',close);res.on('error',close);
  try{res.status(200);res.setHeader('Content-Type','text/event-stream; charset=utf-8');res.setHeader('Cache-Control','no-store, no-transform');res.setHeader('X-Accel-Buffering','no');res.flushHeaders();
   // Subscribe before snapshot to close the read/subscribe race. Clients take max revision.
   send((await this.read(s,id)).revision);if(closed)return;heartbeat=setInterval(()=>{try{if(!res.write(': keepalive\n\n'))close();}catch{close();}},8000);timer=setTimeout(close,12000);
  }catch{close();}
 }
}
