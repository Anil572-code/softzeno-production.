import {
  Body,
  Controller,
  Get,
  Patch,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { JwtAuthGuard } from "../../../auth/jwt-auth.guard";
import { Roles } from "../../../common/decorators/roles.decorator";
import { RolesGuard } from "../../../common/guards/roles.guard";
import { BusinessService } from "../services/business.service";
import { CreateBusinessDto } from "../dto/create-business.dto";
import { UpdateBusinessProfileDto } from "../dto/update-business-profile.dto";

@Controller("business")
@UseGuards(JwtAuthGuard, RolesGuard)
export class BusinessController {
  constructor(private readonly businessService: BusinessService) {}

  @Post()
  @Roles("SUPER_ADMIN")
  create(@Body() dto: CreateBusinessDto) {
    return this.businessService.create(dto);
  }

  @Get()
  @Roles("SUPER_ADMIN")
  findAll() {
    return this.businessService.findAll();
  }

  @Get("profile")
  profile(@Req() req: Request) {
    const user = req.user as { businessId: string };
    return this.businessService.findProfile(user.businessId);
  }

  @Patch("profile")
  @Roles("OWNER", "MANAGER")
  updateProfile(
    @Req() req: Request,
    @Body() dto: UpdateBusinessProfileDto,
  ) {
    const user = req.user as { businessId: string };
    return this.businessService.updateProfile(user.businessId, dto);
  }
}
