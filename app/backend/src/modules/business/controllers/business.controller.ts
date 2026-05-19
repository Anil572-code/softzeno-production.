import { Body, Controller, Get, Post } from "@nestjs/common";
import { BusinessService } from "../services/business.service";
import { CreateBusinessDto } from "../dto/create-business.dto";
import { Patch, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { UpdateBusinessProfileDto } from '../dto/update-business-profile.dto';

@Controller("business")
export class BusinessController {
  constructor(private readonly businessService: BusinessService) {}

  @Post()
  create(@Body() dto: CreateBusinessDto) {
    return this.businessService.create(dto);
  }

  @Get()
  findAll() {
    return this.businessService.findAll();
  }
  @UseGuards(JwtAuthGuard)
@Get('profile')
profile(@Req() req: Request) {
  const user = req.user as any;
  return this.businessService.findProfile(user.businessId);
}

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'MANAGER')
@Patch('profile')
updateProfile(
  @Req() req: Request,
  @Body() dto: UpdateBusinessProfileDto,
) {
  const user = req.user as any;
  return this.businessService.updateProfile(
    user.businessId,
    dto,
  );
}
}
