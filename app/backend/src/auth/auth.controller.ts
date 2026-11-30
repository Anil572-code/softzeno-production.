import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { AcceptOwnerInvitationDto } from "./dto/accept-owner-invitation.dto";
import { AuthService } from "./auth.service";
import { ChangePasswordDto } from "./dto/change-password.dto";
import { LoginDto } from "./dto/login.dto";
import { OwnerInvitationTokenDto } from "./dto/owner-invitation-token.dto";
import { RevokeAllPlatformSessionsDto } from "./dto/revoke-all-platform-sessions.dto";
import { RevokePlatformSessionDto } from "./dto/revoke-platform-session.dto";
import { StartPlatformMfaEnrollmentDto } from "./dto/start-platform-mfa-enrollment.dto";
import { ConfirmPlatformMfaEnrollmentDto } from "./dto/confirm-platform-mfa-enrollment.dto";
import { VerifyPlatformMfaDto } from "./dto/verify-platform-mfa.dto";
import { RegeneratePlatformMfaRecoveryCodesDto } from "./dto/regenerate-platform-mfa-recovery-codes.dto";
import { JwtAuthGuard } from "./jwt-auth.guard";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  private assertPlatformSessionUser(user: any) {
    if (user?.businessId || !user?.platformMembership) {
      throw new ForbiddenException(
        "Platform sessions are available only to platform staff accounts.",
      );
    }
  }

  @Post("login")
  login(@Req() req: Request, @Body() dto: LoginDto) {
    return this.authService.login(dto, {
      userAgent: req.get("user-agent"),
      ipAddress: req.ip || req.socket.remoteAddress || null,
    });
  }

  @Post("platform-mfa/enrollment/start")
  startPlatformMfaEnrollment(
    @Body() dto: StartPlatformMfaEnrollmentDto,
  ) {
    return this.authService.startPlatformMfaEnrollment(dto.challengeToken);
  }

  @Post("platform-mfa/enrollment/confirm")
  confirmPlatformMfaEnrollment(
    @Req() req: Request,
    @Body() dto: ConfirmPlatformMfaEnrollmentDto,
  ) {
    return this.authService.confirmPlatformMfaEnrollment(dto, {
      userAgent: req.get("user-agent"),
      ipAddress: req.ip || req.socket.remoteAddress || null,
    });
  }

  @Post("platform-mfa/verify")
  verifyPlatformMfa(
    @Req() req: Request,
    @Body() dto: VerifyPlatformMfaDto,
  ) {
    return this.authService.verifyPlatformMfa(dto, {
      userAgent: req.get("user-agent"),
      ipAddress: req.ip || req.socket.remoteAddress || null,
    });
  }

  @Post("owner-invitations/inspect")
  inspectOwnerInvitation(@Body() dto: OwnerInvitationTokenDto) {
    return this.authService.getOwnerInvitation(dto.token);
  }

  @Post("owner-invitations/accept")
  acceptOwnerInvitation(@Body() dto: AcceptOwnerInvitationDto) {
    return this.authService.acceptOwnerInvitation(dto);
  }

  @UseGuards(JwtAuthGuard)
  @Get("me")
  me(@Req() req: Request) {
    const user = req.user as any;
    return this.authService.getSessionUser(user.userId, {
      sessionId: user.sessionId,
      membershipId: user.platformMembership?.id,
      securityVersion: user.platformMembership?.securityVersion,
    });
  }

  @UseGuards(JwtAuthGuard)
  @Get("platform-mfa/status")
  platformMfaStatus(@Req() req: Request) {
    const user = req.user as any;
    this.assertPlatformSessionUser(user);
    return this.authService.getPlatformMfaStatus(
      user.userId,
      user.platformMembership.id,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post("platform-mfa/recovery-codes/regenerate")
  regeneratePlatformMfaRecoveryCodes(
    @Req() req: Request,
    @Body() dto: RegeneratePlatformMfaRecoveryCodesDto,
  ) {
    const user = req.user as any;
    this.assertPlatformSessionUser(user);
    return this.authService.regeneratePlatformMfaRecoveryCodes({
      userId: user.userId,
      membershipId: user.platformMembership.id,
      currentSessionId: user.sessionId,
      dto,
    });
  }

  @UseGuards(JwtAuthGuard)
  @Post("logout")
  logout(@Req() req: Request) {
    const user = req.user as any;
    return this.authService.logout(user.userId, user.sessionId, user.businessId);
  }

  @UseGuards(JwtAuthGuard)
  @Get("platform-sessions")
  platformSessions(@Req() req: Request) {
    const user = req.user as any;
    this.assertPlatformSessionUser(user);
    return this.authService.listPlatformSessions(
      user.userId,
      user.sessionId,
    );
  }

  @UseGuards(JwtAuthGuard)
  @Post("platform-sessions/revoke-all")
  revokeAllPlatformSessions(
    @Req() req: Request,
    @Body() dto: RevokeAllPlatformSessionsDto,
  ) {
    const user = req.user as any;
    this.assertPlatformSessionUser(user);
    return this.authService.revokeAllPlatformSessions({
      userId: user.userId,
      membershipId: user.platformMembership?.id,
      reason: dto.reason,
      confirmation: dto.confirmation,
    });
  }

  @UseGuards(JwtAuthGuard)
  @Post("platform-sessions/:reference/revoke")
  revokePlatformSession(
    @Req() req: Request,
    @Param("reference") reference: string,
    @Body() dto: RevokePlatformSessionDto,
  ) {
    const user = req.user as any;
    this.assertPlatformSessionUser(user);
    return this.authService.revokePlatformSession({
      userId: user.userId,
      sessionReference: reference,
      currentSessionId: user.sessionId,
      reason: dto.reason,
    });
  }

  @UseGuards(JwtAuthGuard)
  @Post("change-password")
  changePassword(@Req() req: Request, @Body() dto: ChangePasswordDto) {
    const user = req.user as any;
    return this.authService.changePassword(
      user.userId,
      dto.currentPassword,
      dto.newPassword,
    );
  }
}
