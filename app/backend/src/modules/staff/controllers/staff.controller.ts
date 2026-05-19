import {
  Body,
  Controller,
  Get,
  Post,
  Req,
  UseGuards
} from '@nestjs/common';

import { Request } from 'express';

import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { CreateStaffDto } from '../dto/create-staff.dto';
import { StaffService } from '../services/staff.service';
import { Roles }
from '../../../common/decorators/roles.decorator';

import { RolesGuard }
from '../../../common/guards/roles.guard';

@Controller('staff')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(
 'OWNER',
 'MANAGER'
)
export class StaffController {
  constructor(
    private readonly staffService: StaffService
  ) {}

  @Post()
  createStaff(
    @Req() req: Request,
    @Body() dto: CreateStaffDto
  ) {
    const user = req.user as any;

    return this.staffService.create(
      user.businessId,
      dto
    );
  }
  @Get()
findAll(
  @Req() req: Request
) {
  const user = req.user as any;

  return this.staffService.findAll(
    user.businessId
  );
}
}