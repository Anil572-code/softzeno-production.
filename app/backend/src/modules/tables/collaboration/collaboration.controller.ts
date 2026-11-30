// Staged only. Do not register this controller until migration and runtime guards pass.
import { Body, Controller, HttpException, Param, Post, Req, UseGuards } from '@nestjs/common';
import { PlatformModuleKey } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { commitOperation, DraftError, Scope, validId } from './draft-protocol';
import { openDraft } from './draft-initialization';
import { PostgresDraftStore } from './postgres-store';
import { acquireLease, renewLease, releaseLease, validLeaseToken } from './editor-lease';
import { requestScope } from './request-scope';

@ModuleEntitlement(PlatformModuleKey.TABLES)
@Roles('OWNER','MANAGER')
@Permissions('tables.layout.manage')
@UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard, ModuleEntitlementGuard)
@Controller('tables-collaboration')
export class TablesCollaborationController {
  constructor(private readonly prisma: PrismaService) {}
  private scope(req: Request, areaId: string): Scope {
    return requestScope({user:req.user, headers:req.headers, query:req.query},areaId);
  }
  private async handle<T>(fn:()=>Promise<T>): Promise<T> {
    try { return await fn(); }
    catch (e) {
      if (!(e instanceof DraftError)) throw new HttpException({code:'COLLABORATION_UNAVAILABLE',message:'The shared draft is unavailable. Try again.'},503);
      const status = ['DRAFT_NOT_FOUND','ITEM_NOT_FOUND'].includes(e.code) ? 404 : e.code === 'INVALID_SCOPE' ? 403 : ['REVISION_CONFLICT','ITEM_LOCKED','OPERATION_ID_REUSED','UNSUPPORTED_SOURCE','EDITOR_BUSY','EDIT_LEASE_REQUIRED'].includes(e.code) ? 409 : 400;
      throw new HttpException({code:e.code,message:e.code==='EDITOR_BUSY'?'This floor is being edited on another device. You can view it.':e.code==='EDIT_LEASE_REQUIRED'?'Editing access expired. Reopen the latest draft before editing.':status===409?'The shared draft could not accept this change. Your existing work is not overwritten.':'The shared draft request was not accepted.'},status);
    }
  }
  @Post(':areaId/open')
  open(@Req() req:Request,@Param('areaId') areaId:string,@Body() body:unknown) {
    return this.handle(async()=>{
      if (body !== undefined && (body===null || typeof body!=='object' || Array.isArray(body) || Object.keys(body).length!==0)) throw new DraftError('INVALID_OPERATION');
      return openDraft(this.prisma,this.scope(req,areaId),randomUUID);
    });
  }
  @Post(':areaId/drafts/:draftId/lease')
  acquire(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown) {
    return this.handle(async()=>{
      if (body !== undefined && (body===null || typeof body!=='object' || Array.isArray(body) || Object.keys(body).length!==0)) throw new DraftError('INVALID_OPERATION');
      return acquireLease(this.prisma,this.scope(req,areaId),draftId,randomUUID);
    });
  }
  private token(body:unknown):string {
    if (!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).length!==1 || !('leaseToken' in body) || !validLeaseToken(body.leaseToken)) throw new DraftError('INVALID_LEASE');
    return body.leaseToken;
  }
  @Post(':areaId/drafts/:draftId/lease/renew')
  renew(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown) {
    return this.handle(()=>renewLease(this.prisma,this.scope(req,areaId),draftId,this.token(body)));
  }
  @Post(':areaId/drafts/:draftId/lease/release')
  release(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown) {
    return this.handle(()=>releaseLease(this.prisma,this.scope(req,areaId),draftId,this.token(body)));
  }
  @Post(':areaId/drafts/:draftId/operations')
  commit(@Req() req:Request,@Param('areaId') areaId:string,@Param('draftId') draftId:string,@Body() body:unknown) {
    return this.handle(async()=>{
      if (!validId(draftId)) throw new DraftError('INVALID_OPERATION');
      if (!body || typeof body!=='object' || Array.isArray(body) || Object.keys(body).length!==2 || !('leaseToken' in body) || !validLeaseToken(body.leaseToken) || !('operation' in body)) throw new DraftError('INVALID_LEASE');
      return commitOperation(new PostgresDraftStore(this.prisma,body.leaseToken),this.scope(req,areaId),draftId,body.operation);
    });
  }
}
