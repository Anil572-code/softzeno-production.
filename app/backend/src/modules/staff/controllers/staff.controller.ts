import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { PermissionsGuard } from "../../../common/guards/permissions.guard";
import { Permissions } from "../../../common/decorators/permissions.decorator";
import { requireSelectedOutletId } from "../../../common/utils/selected-outlet.util";
import {
  AssignExistingMultiOutletStaffDto,
  AssignExistingStaffDto,
  CreateMultiOutletStaffDto,
  CreateStaffDto,
  RemoveStaffOutletAccessDto,
  ResetStaffPasswordDto,
  UpdateStaffDto,
  UpdateStaffOutletAccessDto,
  UpdateStaffPermissionsDto,
} from "../dto/create-staff.dto";
import {
  ApplyStaffAccessRoleBaselineDto,
  CreateStaffAccessRoleDto,
  UpdateStaffAccessRoleDto,
} from "../dto/staff-role.dto";
import { StaffService } from "../services/staff.service";

type TenantStaffRequest = Request & {
  user: {
    userId?: string;
    id?: string;
    businessId?: string | null;
    role?: string | null;
    outletAccesses?: Array<{
      businessId?: string | null;
      outletId?: string | null;
      role?: string | null;
      permissions?: string[];
      isPrimary?: boolean;
      isActive?: boolean;
    }>;
  };
};

@Controller("staff")
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class StaffController {
  constructor(private readonly staffService: StaffService) {}

  @Get("permissions")
  @Permissions("settings.staff.view")
  permissions(@Req() req: TenantStaffRequest) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.permissionCatalog(
      req.user.businessId ?? "",
      req.user,
      outletId,
    );
  }

  @Post("roles")
  @Permissions("settings.roles.manage")
  createRole(
    @Req() req: TenantStaffRequest,
    @Body() dto: CreateStaffAccessRoleDto,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.createAccessRole(
      req.user.businessId ?? "",
      req.user,
      outletId,
      dto,
    );
  }

  @Patch("roles/:roleId")
  @Permissions("settings.roles.manage")
  updateRole(
    @Req() req: TenantStaffRequest,
    @Param("roleId") roleId: string,
    @Body() dto: UpdateStaffAccessRoleDto,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.updateAccessRole(
      req.user.businessId ?? "",
      req.user,
      outletId,
      roleId,
      dto,
    );
  }

  @Post("roles/:roleId/apply")
  @Permissions("settings.roles.manage")
  applyRoleBaseline(
    @Req() req: TenantStaffRequest,
    @Param("roleId") roleId: string,
    @Body() dto: ApplyStaffAccessRoleBaselineDto,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.applyAccessRoleBaseline(
      req.user.businessId ?? "",
      req.user,
      outletId,
      roleId,
      dto,
    );
  }

  @Get("multi-outlet/context")
  @Permissions("settings.staff.manage")
  multiOutletContext(@Req() req: TenantStaffRequest) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.multiOutletContext(
      req.user.businessId ?? "",
      req.user,
      outletId,
    );
  }

  @Get("business-users/multi-outlet")
  @Permissions("settings.staff.manage")
  multiOutletBusinessUsers(
    @Req() req: TenantStaffRequest,
    @Query() query: Record<string, unknown>,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.multiOutletBusinessUsers(
      req.user.businessId ?? "",
      req.user,
      outletId,
      query,
    );
  }

  @Get("business-users")
  @Permissions("settings.staff.manage")
  availableBusinessUsers(
    @Req() req: TenantStaffRequest,
    @Query() query: Record<string, unknown>,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.availableBusinessUsers(
      req.user.businessId ?? "",
      req.user,
      outletId,
      query,
    );
  }

  @Get("audit")
  @Permissions("settings.staff.view")
  accessAudit(
    @Req() req: TenantStaffRequest,
    @Query() query: Record<string, unknown>,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.accessAudit(
      req.user.businessId ?? "",
      req.user,
      outletId,
      query,
    );
  }

  @Get()
  @Permissions("settings.staff.view")
  findAll(
    @Req() req: TenantStaffRequest,
    @Query() query: Record<string, unknown>,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.findAll(
      req.user.businessId ?? "",
      req.user,
      outletId,
      query,
    );
  }

  @Post("multi-outlet/create")
  @Permissions("settings.staff.manage")
  createMultiOutletStaff(
    @Req() req: TenantStaffRequest,
    @Body() dto: CreateMultiOutletStaffDto,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.createMultiOutlet(
      req.user.businessId ?? "",
      req.user,
      outletId,
      dto,
    );
  }

  @Post("multi-outlet/assign-existing")
  @Permissions("settings.staff.manage")
  assignExistingMultiOutletStaff(
    @Req() req: TenantStaffRequest,
    @Body() dto: AssignExistingMultiOutletStaffDto,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.assignExistingMultiOutlet(
      req.user.businessId ?? "",
      req.user,
      outletId,
      dto,
    );
  }

  @Post()
  @Permissions("settings.staff.manage")
  createStaff(
    @Req() req: TenantStaffRequest,
    @Body() dto: CreateStaffDto,
  ) {
    const outletId = this.requireMatchingOutlet(req, dto.outletId);
    return this.staffService.create(
      req.user.businessId ?? "",
      req.user,
      outletId,
      dto,
    );
  }

  @Post("assign-existing")
  @Permissions("settings.staff.manage")
  assignExistingStaff(
    @Req() req: TenantStaffRequest,
    @Body() dto: AssignExistingStaffDto,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.assignExisting(
      req.user.businessId ?? "",
      req.user,
      outletId,
      dto,
    );
  }

  @Get(":id/outlet-access")
  @Permissions("settings.staff.manage")
  outletAccessContext(
    @Req() req: TenantStaffRequest,
    @Param("id") staffId: string,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.outletAccessContext(
      req.user.businessId ?? "",
      req.user,
      outletId,
      staffId,
    );
  }

  @Patch(":id/outlet-access/:outletId")
  @Permissions("settings.staff.manage")
  updateOutletAccess(
    @Req() req: TenantStaffRequest,
    @Param("id") staffId: string,
    @Param("outletId") outletId: string,
    @Body() dto: UpdateStaffOutletAccessDto,
  ) {
    requireSelectedOutletId(req);
    return this.staffService.updateOutletAccess(
      req.user.businessId ?? "",
      req.user,
      staffId,
      outletId,
      dto,
    );
  }

  @Post(":id/outlet-access/:outletId/remove")
  @Permissions("settings.staff.manage")
  removeOutletAccess(
    @Req() req: TenantStaffRequest,
    @Param("id") staffId: string,
    @Param("outletId") outletId: string,
    @Body() dto: RemoveStaffOutletAccessDto,
  ) {
    requireSelectedOutletId(req);
    return this.staffService.removeOutletAccess(
      req.user.businessId ?? "",
      req.user,
      staffId,
      outletId,
      dto,
    );
  }

  @Patch(":id")
  @Permissions("settings.staff.manage")
  updateStaff(
    @Req() req: TenantStaffRequest,
    @Param("id") staffId: string,
    @Body() dto: UpdateStaffDto,
  ) {
    const outletId = this.requireMatchingOutlet(req, dto.outletId);
    return this.staffService.update(
      req.user.businessId ?? "",
      req.user,
      outletId,
      staffId,
      dto,
    );
  }

  @Patch(":id/permissions")
  @Permissions("settings.permissions.manage")
  updateStaffPermissions(
    @Req() req: TenantStaffRequest,
    @Param("id") staffId: string,
    @Body() dto: UpdateStaffPermissionsDto,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.updatePermissions(
      req.user.businessId ?? "",
      req.user,
      outletId,
      staffId,
      dto,
    );
  }

  @Patch(":id/password")
  @Permissions("settings.staff.manage")
  resetPassword(
    @Req() req: TenantStaffRequest,
    @Param("id") staffId: string,
    @Body() dto: ResetStaffPasswordDto,
  ) {
    const outletId = requireSelectedOutletId(req);
    return this.staffService.resetPassword(
      req.user.businessId ?? "",
      req.user,
      outletId,
      staffId,
      dto,
    );
  }

  private requireMatchingOutlet(req: TenantStaffRequest, suppliedOutletId?: string) {
    const selectedOutletId = requireSelectedOutletId(req);
    const supplied = String(suppliedOutletId ?? "").trim();
    if (supplied && supplied !== selectedOutletId) {
      throw new BadRequestException({
        code: "OUTLET_CONTEXT_MISMATCH",
        message: "The requested staff outlet does not match the current Work Context.",
      });
    }
    return selectedOutletId;
  }
}
