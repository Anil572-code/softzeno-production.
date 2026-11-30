import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Roles } from "../../../common/decorators/roles.decorator";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { ChangePlatformMemberRoleDto } from "../dto/change-platform-member-role.dto";
import { PlatformMemberLifecycleDto } from "../dto/platform-member-lifecycle.dto";
import { PlatformMemberQueryDto } from "../dto/platform-team-query.dto";
import { PreviewPlatformMemberRoleDto } from "../dto/preview-platform-member-role.dto";
import { UpdatePlatformAccessExpiryDto } from "../dto/update-platform-access-expiry.dto";
import { UpdatePlatformMemberProfileDto } from "../dto/update-platform-member-profile.dto";
import { PlatformTeamMemberService } from "../services/platform-team-member.service";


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
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformMembersController {
  constructor(
    private readonly members: PlatformTeamMemberService,
  ) {}

  @Get("roles")
  @Roles("SUPER_ADMIN", "SUPPORT_ADMIN")
  roles(@Req() req: PlatformAuthRequest) {
    return this.members.getRoleCatalogue(req.user);
  }

  @Get("members")
  @Roles("SUPER_ADMIN", "SUPPORT_ADMIN")
  list(
    @Req() req: PlatformAuthRequest,
    @Query() query: PlatformMemberQueryDto,
  ) {
    return this.members.listMembers(req.user, query);
  }

  @Get("members/:membershipId")
  @Roles("SUPER_ADMIN", "SUPPORT_ADMIN")
  get(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
  ) {
    return this.members.getMember(req.user, membershipId);
  }

  @Patch("members/:membershipId/profile")
  @Roles("SUPER_ADMIN")
  updateProfile(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: UpdatePlatformMemberProfileDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.members.updateProfile(
      req.user,
      membershipId,
      dto,
      idempotencyKey,
    );
  }

  @Post("members/:membershipId/role-preview")
  @Roles("SUPER_ADMIN")
  previewRoleChange(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: PreviewPlatformMemberRoleDto,
  ) {
    return this.members.previewRoleChange(
      req.user,
      membershipId,
      dto,
    );
  }

  @Patch("members/:membershipId/role")
  @Roles("SUPER_ADMIN")
  changeRole(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: ChangePlatformMemberRoleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.members.changeRole(
      req.user,
      membershipId,
      dto,
      idempotencyKey,
    );
  }

  @Post("members/:membershipId/suspend")
  @Roles("SUPER_ADMIN")
  suspend(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: PlatformMemberLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.members.suspend(
      req.user,
      membershipId,
      dto,
      idempotencyKey,
    );
  }

  @Post("members/:membershipId/restore")
  @Roles("SUPER_ADMIN")
  restore(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: PlatformMemberLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.members.restore(
      req.user,
      membershipId,
      dto,
      idempotencyKey,
    );
  }

  @Post("members/:membershipId/archive")
  @Roles("SUPER_ADMIN")
  archive(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: PlatformMemberLifecycleDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.members.archive(
      req.user,
      membershipId,
      dto,
      idempotencyKey,
    );
  }

  @Patch("members/:membershipId/access-expiry")
  @Roles("SUPER_ADMIN")
  accessExpiry(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: UpdatePlatformAccessExpiryDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.members.updateAccessExpiry(
      req.user,
      membershipId,
      dto,
      idempotencyKey,
    );
  }
}
