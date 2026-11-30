import { Body, Controller, Get, Param, Post, Query, Req, UseGuards } from "@nestjs/common";
import { PlatformModuleKey } from "@prisma/client";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { Roles } from "../../../common/decorators/roles.decorator";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";
import { FinanceWithholdingTaxAuthorityService } from "../services/finance-withholding-tax-authority.service";
type R = Request & { user: { userId: string; email: string; role: string; businessId: string } };
const ROLES = ["OWNER", "MANAGER", "ACCOUNTANT"] as const;
@Controller("finance/withholding-tax") @UseGuards(JwtAuthGuard, RolesGuard, PermissionsGuard)
export class FinanceWithholdingTaxController {
  constructor(private readonly subscriptions: SubscriptionPolicyService, private readonly svc: FinanceWithholdingTaxAuthorityService) {}
  @Get("profile") @Roles(...ROLES) @Permissions("finance.journal.view") async profile(@Req() r:R){await this.ent(r);return this.svc.profile(r.user.businessId)}
  @Get("eligible-accounts") @Roles(...ROLES) @Permissions("finance.journal.view") async accounts(@Req() r:R){await this.ent(r);return this.svc.eligibleAccounts(r.user.businessId)}
  @Post("profile") @Roles(...ROLES) @Permissions("finance.journal.create") async save(@Req() r:R,@Body() b:any){await this.ent(r);return this.svc.updateProfile(r.user.businessId,b,this.actor(r,b?.reason))}
  @Get("source-lines") @Roles(...ROLES) @Permissions("finance.journal.view") async sources(@Req() r:R,@Query("direction") d?:string){await this.ent(r);return this.svc.sourceLines(r.user.businessId,d)}
  @Get("entries") @Roles(...ROLES) @Permissions("finance.journal.view") async entries(@Req() r:R){await this.ent(r);return this.svc.listEntries(r.user.businessId)}
  @Get("settlements") @Roles(...ROLES) @Permissions("finance.journal.view") async settlements(@Req() r:R){await this.ent(r);return this.svc.listSettlements(r.user.businessId)}
  @Post("entries") @Roles(...ROLES) @Permissions("finance.journal.create") async create(@Req() r:R,@Body() b:any){await this.ent(r);return this.svc.createEntry(r.user.businessId,b,this.actor(r,b?.reason))}
  @Post("entries/:id/activate") @Roles(...ROLES) @Permissions("finance.journal.post") async activate(@Req() r:R,@Param("id") id:string,@Body() b:any){await this.ent(r);return this.svc.activateEntry(r.user.businessId,id,b,this.actor(r,b?.reason))}
  @Post("entries/:id/cancel") @Roles(...ROLES) @Permissions("finance.journal.create") async cancelEntry(@Req() r:R,@Param("id") id:string,@Body() b:any){await this.ent(r);return this.svc.cancelEntry(r.user.businessId,id,b,this.actor(r,b?.reason))}
  @Post("entries/:id/settlements") @Roles(...ROLES) @Permissions("finance.journal.create") async createSettlement(@Req() r:R,@Param("id") id:string,@Body() b:any){await this.ent(r);return this.svc.createSettlement(r.user.businessId,id,b,this.actor(r,b?.reason))}
  @Post("settlements/:id/approve") @Roles(...ROLES) @Permissions("finance.journal.approve") async approve(@Req() r:R,@Param("id") id:string,@Body() b:any){await this.ent(r);return this.svc.approveSettlement(r.user.businessId,id,b,this.actor(r,b?.reason))}
  @Post("settlements/:id/post") @Roles(...ROLES) @Permissions("finance.journal.post") async post(@Req() r:R,@Param("id") id:string,@Body() b:any){await this.ent(r);return this.svc.postSettlement(r.user.businessId,id,b,this.actor(r,b?.reason))}
  @Post("settlements/:id/cancel") @Roles(...ROLES) @Permissions("finance.journal.create") async cancelSettlement(@Req() r:R,@Param("id") id:string,@Body() b:any){await this.ent(r);return this.svc.cancelSettlement(r.user.businessId,id,b,this.actor(r,b?.reason))}
  @Post("settlements/:id/reverse") @Roles(...ROLES) @Permissions("finance.journal.reverse") async reverse(@Req() r:R,@Param("id") id:string,@Body() b:any){await this.ent(r);return this.svc.reverseSettlement(r.user.businessId,id,b,this.actor(r,b?.reason))}
  private actor(r:R,reason?:unknown){return{actorUserId:r.user.userId,actorName:r.user.email,actorRole:r.user.role,reason:String(reason??"").trim()||undefined}}
  private async ent(r:R){await this.subscriptions.assertModuleOperationalAccess(r.user.businessId,PlatformModuleKey.FINANCE_CORE)}
}
