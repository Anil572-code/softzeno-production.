import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Roles } from "../../../common/decorators/roles.decorator";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { CreatePlatformInvitationDto } from "../dto/create-platform-invitation.dto";
import { PlatformInvitationQueryDto } from "../dto/platform-team-query.dto";
import { ReissuePlatformInvitationDto } from "../dto/reissue-platform-invitation.dto";
import { RevokePlatformInvitationDto } from "../dto/revoke-platform-invitation.dto";
import { PlatformStaffInvitationService } from "../services/platform-staff-invitation.service";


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


@Controller("admin/platform-team/invitations")
@UseGuards(JwtAuthGuard, RolesGuard)
export class PlatformInvitationsController {
  constructor(
    private readonly invitations: PlatformStaffInvitationService,
  ) {}

  @Get()
  @Roles("SUPER_ADMIN", "SUPPORT_ADMIN")
  list(
    @Req() req: PlatformAuthRequest,
    @Query() query: PlatformInvitationQueryDto,
  ) {
    return this.invitations.listInvitations(req.user, query);
  }

  @Post()
  @Roles("SUPER_ADMIN")
  create(
    @Req() req: PlatformAuthRequest,
    @Body() dto: CreatePlatformInvitationDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.invitations.createInvitation(
      req.user,
      dto,
      idempotencyKey,
    );
  }

  @Post(":invitationId/reissue")
  @Roles("SUPER_ADMIN")
  reissue(
    @Req() req: PlatformAuthRequest,
    @Param("invitationId") invitationId: string,
    @Body() dto: ReissuePlatformInvitationDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.invitations.reissueInvitation(
      req.user,
      invitationId,
      dto,
      idempotencyKey,
    );
  }

  @Post(":invitationId/revoke")
  @Roles("SUPER_ADMIN")
  revoke(
    @Req() req: PlatformAuthRequest,
    @Param("invitationId") invitationId: string,
    @Body() dto: RevokePlatformInvitationDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.invitations.revokeInvitation(
      req.user,
      invitationId,
      dto,
      idempotencyKey,
    );
  }
}
