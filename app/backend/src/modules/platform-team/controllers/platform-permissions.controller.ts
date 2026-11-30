import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { PlatformPermissions } from "../../../common/decorators/platform-permissions.decorator";
import { PlatformPermissionsGuard } from "../../../common/guards/platform-permissions.guard";
import {
  PreviewPlatformMemberPermissionsDto,
  UpdatePlatformMemberPermissionsDto,
} from "../dto/platform-member-permissions.dto";
import { PlatformPermissionAuthorityService } from "../services/platform-permission-authority.service";

type PlatformAuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string | null;
    platformMembership?: {
      id: string;
      reference: string;
      role: string;
      status: string;
      accessExpiresAt: Date | string | null;
      securityVersion: number;
      version: number;
    } | null;
  };
};

@Controller("admin/platform-team")
@UseGuards(JwtAuthGuard, PlatformPermissionsGuard)
export class PlatformPermissionsController {
  constructor(
    private readonly permissions: PlatformPermissionAuthorityService,
  ) {}

  @Get("permissions/catalogue")
  @PlatformPermissions("platform_admins.permissions.view")
  catalogue(@Req() req: PlatformAuthRequest) {
    return this.permissions.getCatalogue(req.user);
  }

  @Get("members/:membershipId/permissions")
  @PlatformPermissions("platform_admins.permissions.view")
  memberPermissions(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
  ) {
    return this.permissions.getMemberPermissions(
      req.user,
      membershipId,
    );
  }

  @Post("members/:membershipId/permissions-preview")
  @PlatformPermissions("platform_admins.permissions.manage")
  preview(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: PreviewPlatformMemberPermissionsDto,
  ) {
    return this.permissions.previewMemberPermissions(
      req.user,
      membershipId,
      dto,
    );
  }

  @Patch("members/:membershipId/permissions")
  @PlatformPermissions("platform_admins.permissions.manage")
  update(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: UpdatePlatformMemberPermissionsDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.permissions.updateMemberPermissions(
      req.user,
      membershipId,
      dto,
      idempotencyKey,
    );
  }
}
