import { Body, Controller, Get, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import type { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';
import { PublicQrMenuService } from '../services/public-qr-menu.service';

class SetQrPublicationDto {
  @IsBoolean()
  enabled!: boolean;
}

@ModuleEntitlement(PlatformModuleKey.MENU)
@Controller('menu/qr')
@UseGuards(JwtAuthGuard, ModuleEntitlementGuard, PermissionsGuard)
export class MenuQrAdminController {
  constructor(private readonly qr: PublicQrMenuService) {}

  @Get()
  @Permissions('menu.view')
  status(@Req() req: Request) {
    const actor = req.user as { businessId: string };
    return this.qr.adminStatus(actor.businessId, requireSelectedOutletId(req));
  }

  @Post('publish')
  @Permissions('menu.outlets.manage')
  publish(@Req() req: Request) {
    const actor = req.user as { businessId: string; id?: string };
    return this.qr.publish(actor.businessId, requireSelectedOutletId(req), actor.id || null);
  }

  @Patch('publication')
  @Permissions('menu.outlets.manage')
  setPublication(@Req() req: Request, @Body() dto: SetQrPublicationDto) {
    const actor = req.user as { businessId: string; id?: string };
    return this.qr.setPublished(actor.businessId, requireSelectedOutletId(req), actor.id || null, dto.enabled);
  }
}
