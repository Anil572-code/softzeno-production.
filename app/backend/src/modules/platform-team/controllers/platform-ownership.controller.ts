import {
  Body,
  Controller,
  Get,
  Headers,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Roles } from "../../../common/decorators/roles.decorator";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { BootstrapPlatformOwnerDto } from "../dto/bootstrap-platform-owner.dto";
import { PlatformOwnershipService } from "../services/platform-ownership.service";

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
export class PlatformOwnershipController {
  constructor(
    private readonly ownershipService: PlatformOwnershipService,
  ) {}

  @Get("ownership")
  @Roles("SUPER_ADMIN")
  getOwnership(@Req() req: PlatformAuthRequest) {
    return this.ownershipService.getOwnershipStatus(req.user);
  }

  @Post("bootstrap-owner")
  @Roles("SUPER_ADMIN")
  bootstrapOwner(
    @Req() req: PlatformAuthRequest,
    @Body() dto: BootstrapPlatformOwnerDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    return this.ownershipService.bootstrapOwner(
      req.user,
      dto,
      idempotencyKey,
    );
  }
}
