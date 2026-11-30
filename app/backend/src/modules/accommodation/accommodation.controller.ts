import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { PlatformModuleKey } from "@prisma/client";
import { JwtAuthGuard } from "../../auth/jwt-auth.guard";
import { Roles } from "../../common/decorators/roles.decorator";
import { ModuleEntitlement } from "../../common/decorators/module-entitlement.decorator";
import { RolesGuard } from "../../common/guards/roles.guard";
import { ModuleEntitlementGuard } from "../../common/guards/module-entitlement.guard";
import { AccommodationWorkOutletGuard, AllowUnboundAccommodationProperty } from './accommodation-work-outlet.guard';
import { AccommodationService } from "./accommodation.service";
import { UpdateAccommodationPosOutletDto } from "./pos-outlet-binding.dto";
import { CreateBlockDto, CreatePropertyDto, CreateUnitDto, CreateUnitTypeDto, QuickAddAccommodationRoomsDto, UpdatePropertyDto, UpdateUnitDto, UpdateUnitTypeDto } from "./accommodation.dto";

// All routes remain inaccessible while HOTEL_ROOMS is inactive in existing product governance.
@Controller("accommodation")
@UseGuards(JwtAuthGuard, RolesGuard, ModuleEntitlementGuard, AccommodationWorkOutletGuard)
@Roles("OWNER", "MANAGER")
@ModuleEntitlement(PlatformModuleKey.HOTEL_ROOMS)
export class AccommodationController {
  constructor(private readonly accommodation: AccommodationService) {}
  private user(req: Request) { return req.user as { businessId?: string | null; id?: string | null; userId?: string | null; role?: string | null }; }
  // Existing JWT, OWNER/MANAGER and HOTEL_ROOMS entitlement guards apply to quick setup too.
  @Post("rooms/quick-add") quickAddRooms(@Req() req: Request, @Body() dto: QuickAddAccommodationRoomsDto) { return this.accommodation.quickAddRooms(this.user(req), dto, String(req.header('x-softzeno-outlet-id') || '').trim()); }
  // General operations list only properties mapped to the currently authorized outlet.
  @Get("properties") listProperties(@Req() req: Request) {
    return this.accommodation.listProperties(this.user(req), String(req.header('x-softzeno-outlet-id') || '').trim());
  }
  // Only the owner can discover unbound properties to complete initial hotel setup.
  @Get("properties/unbound")
  @Roles("OWNER")
  listUnboundProperties(@Req() req: Request) { return this.accommodation.listUnboundProperties(this.user(req)); }
  @Post("properties") createProperty(@Req() req: Request, @Body() dto: CreatePropertyDto) {
    return this.accommodation.createProperty(this.user(req), dto, String(req.header('x-softzeno-outlet-id') || '').trim());
  }
  // R5C1 is configuration only: it cannot create, transform or settle POS orders.
  @Get("properties/:propertyId/pos-outlets")
  @Roles("OWNER")
  @AllowUnboundAccommodationProperty()
  async listPosOutlets(@Req() req: Request, @Param("propertyId") propertyId: string) {
    const workOutlet = String(req.header('x-softzeno-outlet-id') || '').trim();
    if (!workOutlet) throw new ForbiddenException('Current work outlet required');
    return this.accommodation.listPosOutlets(this.user(req), propertyId, workOutlet);
  }
  // Owners may connect an unbound hotel to THEIR CURRENT work outlet only.
  // No endpoint option to select another outlet or disconnect an active binding.
  // Rebinding is reserved for a separately governed administrative process.
  @Patch("properties/:propertyId/pos-outlet")
  @Roles("OWNER")
  @AllowUnboundAccommodationProperty()
  updatePosOutlet(@Req() req: Request, @Param("propertyId") propertyId: string, @Body() dto: UpdateAccommodationPosOutletDto) {
    const user = req.user as { businessId?: string | null; userId?: string | null; id?: string | null; sub?: string | null };
    const workOutlet = String(req.header('x-softzeno-outlet-id') || '').trim();
    if (!workOutlet || dto.outletId !== workOutlet || dto.expectedOutletId !== null) {
      throw new ForbiddenException('Only an unbound hotel may be connected to the current work outlet. Changing an existing binding requires governed administration.');
    }
    return this.accommodation.updatePosOutlet(user, propertyId, dto);
  }
  @Patch("properties/:propertyId") updateProperty(@Req() req: Request, @Param("propertyId") id: string, @Body() dto: UpdatePropertyDto) { return this.accommodation.updateProperty(this.user(req), id, dto); }
  @Get("properties/:propertyId/unit-types") listTypes(@Req() req: Request, @Param("propertyId") propertyId: string) { return this.accommodation.listTypes(this.user(req), propertyId); }
  @Post("properties/:propertyId/unit-types") createType(@Req() req: Request, @Param("propertyId") propertyId: string, @Body() dto: CreateUnitTypeDto) { return this.accommodation.createType(this.user(req), propertyId, dto); }
  @Patch("properties/:propertyId/unit-types/:typeId") updateType(@Req() req: Request, @Param("propertyId") propertyId: string, @Param("typeId") typeId: string, @Body() dto: UpdateUnitTypeDto) { return this.accommodation.updateType(this.user(req), propertyId, typeId, dto); }
  @Get("properties/:propertyId/units") listUnits(@Req() req: Request, @Param("propertyId") propertyId: string) { return this.accommodation.listUnits(this.user(req), propertyId); }
  @Post("properties/:propertyId/units") createUnit(@Req() req: Request, @Param("propertyId") propertyId: string, @Body() dto: CreateUnitDto) { return this.accommodation.createUnit(this.user(req), propertyId, dto); }
  @Patch("properties/:propertyId/units/:unitId") updateUnit(@Req() req: Request, @Param("propertyId") propertyId: string, @Param("unitId") unitId: string, @Body() dto: UpdateUnitDto) { return this.accommodation.updateUnit(this.user(req), propertyId, unitId, dto); }
  @Get("properties/:propertyId/units/:unitId/blocks") listBlocks(@Req() req: Request, @Param("propertyId") propertyId: string, @Param("unitId") unitId: string) { return this.accommodation.listBlocks(this.user(req), propertyId, unitId); }
  @Post("properties/:propertyId/units/:unitId/blocks") createBlock(@Req() req: Request, @Param("propertyId") propertyId: string, @Param("unitId") unitId: string, @Body() dto: CreateBlockDto) { return this.accommodation.createBlock(this.user(req), propertyId, unitId, dto); }
  @Post("properties/:propertyId/units/:unitId/blocks/:blockId/cancel") cancelBlock(@Req() req: Request, @Param("propertyId") propertyId: string, @Param("unitId") unitId: string, @Param("blockId") blockId: string) { return this.accommodation.cancelBlock(this.user(req), propertyId, unitId, blockId); }
}
