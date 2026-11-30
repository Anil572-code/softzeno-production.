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
import {
  RevokePlatformMemberSessionsDto,
  RevokePlatformTeamSessionDto,
} from "../dto/revoke-platform-team-session.dto";
import {
  PlatformTeamActivityQueryDto,
  PlatformTeamSessionQueryDto,
} from "../dto/platform-team-workspace-query.dto";
import { PlatformTeamWorkspaceService } from "../services/platform-team-workspace.service";

type PlatformAuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string | null;
    sessionId?: string | null;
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
export class PlatformTeamWorkspaceController {
  constructor(
    private readonly workspace: PlatformTeamWorkspaceService,
  ) {}

  @Get("overview")
  @Roles("SUPER_ADMIN", "SUPPORT_ADMIN")
  overview(@Req() req: PlatformAuthRequest) {
    return this.workspace.getOverview(req.user);
  }

  @Get("activity")
  @Roles("SUPER_ADMIN", "SUPPORT_ADMIN")
  activity(
    @Req() req: PlatformAuthRequest,
    @Query() query: PlatformTeamActivityQueryDto,
  ) {
    return this.workspace.listActivity(req.user, query);
  }

  @Get("sessions")
  @Roles("SUPER_ADMIN", "SUPPORT_ADMIN")
  sessions(
    @Req() req: PlatformAuthRequest,
    @Query() query: PlatformTeamSessionQueryDto,
  ) {
    return this.workspace.listSessions(req.user, query);
  }

  @Post("sessions/:reference/revoke")
  @Roles("SUPER_ADMIN")
  revokeSession(
    @Req() req: PlatformAuthRequest,
    @Param("reference") reference: string,
    @Body() dto: RevokePlatformTeamSessionDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.workspace.revokeSession(
      req.user,
      reference,
      dto.reason,
      idempotencyKey,
    );
  }

  @Post("members/:membershipId/revoke-sessions")
  @Roles("SUPER_ADMIN")
  revokeMemberSessions(
    @Req() req: PlatformAuthRequest,
    @Param("membershipId") membershipId: string,
    @Body() dto: RevokePlatformMemberSessionsDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.workspace.revokeMemberSessions(
      req.user,
      membershipId,
      dto,
      idempotencyKey,
    );
  }
}
