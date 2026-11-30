import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { PlatformModuleKey } from '@prisma/client';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ModuleEntitlement } from '../../common/decorators/module-entitlement.decorator';
import { RolesGuard } from '../../common/guards/roles.guard';
import { ModuleEntitlementGuard } from '../../common/guards/module-entitlement.guard';
import { AccommodationWorkOutletGuard } from './accommodation-work-outlet.guard';
import { CreateHousekeepingTaskDto, SetRoomConditionDto, UpdateHousekeepingTaskDto } from './housekeeping.dto';
import { HousekeepingService } from './housekeeping.service';
@Controller('accommodation/properties/:propertyId/housekeeping')
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard, AccommodationWorkOutletGuard)
@Roles('OWNER', 'MANAGER')
@ModuleEntitlement(PlatformModuleKey.HOUSEKEEPING)
export class HousekeepingController {
  constructor(private readonly service: HousekeepingService) {}
  private user(req: Request) { return req.user as { id?: string | null; businessId?: string | null }; }
  @Get('rooms') rooms(@Req() req: Request, @Param('propertyId') propertyId: string) { return this.service.rooms(this.user(req), propertyId); }
  @Get('tasks') tasks(@Req() req: Request, @Param('propertyId') propertyId: string) { return this.service.tasks(this.user(req), propertyId); }
  @Post('rooms/:unitId/condition') condition(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('unitId') unitId: string, @Body() dto: SetRoomConditionDto) { return this.service.condition(this.user(req), propertyId, unitId, dto); }
  @Post('tasks') createTask(@Req() req: Request, @Param('propertyId') propertyId: string, @Body() dto: CreateHousekeepingTaskDto) { return this.service.createTask(this.user(req), propertyId, dto); }
  @Patch('tasks/:taskId') updateTask(@Req() req: Request, @Param('propertyId') propertyId: string, @Param('taskId') taskId: string, @Body() dto: UpdateHousekeepingTaskDto) { return this.service.updateTask(this.user(req), propertyId, taskId, dto); }
}
