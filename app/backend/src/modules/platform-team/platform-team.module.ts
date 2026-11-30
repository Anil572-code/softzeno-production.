import { Module } from "@nestjs/common";
import { PlatformPermissionsGuard } from "../../common/guards/platform-permissions.guard";
import { PlatformInvitationAuthController } from "./controllers/platform-invitation-auth.controller";
import { PlatformInvitationsController } from "./controllers/platform-invitations.controller";
import { PlatformMembersController } from "./controllers/platform-members.controller";
import { PlatformOwnershipController } from "./controllers/platform-ownership.controller";
import { PlatformPermissionsController } from "./controllers/platform-permissions.controller";
import { PlatformTeamWorkspaceController } from "./controllers/platform-team-workspace.controller";
import { PlatformAuditCenterController } from "./controllers/platform-audit-center.controller";
import { PlatformAuditCenterService } from "./services/platform-audit-center.service";
import { PlatformAccessCommandService } from "./services/platform-access-command.service";
import { PlatformOwnershipService } from "./services/platform-ownership.service";
import { PlatformPermissionAuthorityService } from "./services/platform-permission-authority.service";
import { PlatformStaffInvitationService } from "./services/platform-staff-invitation.service";
import { PlatformTeamMemberService } from "./services/platform-team-member.service";
import { PlatformTeamWorkspaceService } from "./services/platform-team-workspace.service";

@Module({
  controllers: [
    PlatformOwnershipController,
    PlatformMembersController,
    PlatformInvitationsController,
    PlatformInvitationAuthController,
    PlatformPermissionsController,
    PlatformTeamWorkspaceController,
    PlatformAuditCenterController,
  ],
  providers: [
    PlatformOwnershipService,
    PlatformAccessCommandService,
    PlatformPermissionAuthorityService,
    PlatformPermissionsGuard,
    PlatformStaffInvitationService,
    PlatformTeamMemberService,
    PlatformTeamWorkspaceService,
    PlatformAuditCenterService,
  ],
  exports: [
    PlatformOwnershipService,
    PlatformPermissionAuthorityService,
    PlatformPermissionsGuard,
    PlatformStaffInvitationService,
    PlatformTeamMemberService,
    PlatformTeamWorkspaceService,
  ],
})
export class PlatformTeamModule {}
