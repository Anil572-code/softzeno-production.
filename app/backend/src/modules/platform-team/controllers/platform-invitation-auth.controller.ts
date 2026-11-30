import { Body, Controller, Post } from "@nestjs/common";
import { AcceptPlatformInvitationDto } from "../dto/accept-platform-invitation.dto";
import { PlatformInvitationTokenDto } from "../dto/platform-invitation-token.dto";
import { PlatformStaffInvitationService } from "../services/platform-staff-invitation.service";

@Controller("auth/platform-invitations")
export class PlatformInvitationAuthController {
  constructor(
    private readonly invitations: PlatformStaffInvitationService,
  ) {}

  @Post("inspect")
  inspect(@Body() dto: PlatformInvitationTokenDto) {
    return this.invitations.inspectInvitation(dto.token);
  }

  @Post("accept")
  accept(@Body() dto: AcceptPlatformInvitationDto) {
    return this.invitations.acceptInvitation(dto);
  }
}
