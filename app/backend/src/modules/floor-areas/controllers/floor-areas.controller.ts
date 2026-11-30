import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Request } from 'express';

import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';
import { CreateFloorAreaDto } from '../dto/create-floor-area.dto';
import { SaveFloorLayoutDto } from '../dto/save-floor-layout.dto';
import { UpdateFloorAreaDto } from '../dto/update-floor-area.dto';
import { FloorAreasService } from '../services/floor-areas.service';

@Controller('floor-areas')
@UseGuards(JwtAuthGuard)
export class FloorAreasController {
  constructor(
    private readonly floorAreasService: FloorAreasService,
  ) {}

  @Get()
  findAll(@Req() req: Request) {
    const user = req.user as any;

    const outletId = requireSelectedOutletId(req);

    return this.floorAreasService.findAll(user.businessId, outletId);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Post()
  create(
    @Req() req: Request,
    @Body() dto: CreateFloorAreaDto,
  ) {
    const user = req.user as any;

    const outletId = requireSelectedOutletId(req);

    return this.floorAreasService.create(
      user.businessId,
      outletId,
      dto,
    );
  }

  @Get(':id/layout')
  getLayout(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const user = req.user as any;

    const outletId = requireSelectedOutletId(req);

    return this.floorAreasService.getLayout(
      user.businessId,
      outletId,
      id,
    );
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Put(':id/layout')
  saveLayout(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: SaveFloorLayoutDto,
  ) {
    const user = req.user as any;

    const outletId = requireSelectedOutletId(req);

    return this.floorAreasService.saveLayout(
      user.businessId,
      outletId,
      id,
      dto,
    );
  }

  @Get(':id')
  findOne(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const user = req.user as any;

    const outletId = requireSelectedOutletId(req);

    return this.floorAreasService.findOne(
      user.businessId,
      outletId,
      id,
    );
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Patch(':id')
  update(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateFloorAreaDto,
  ) {
    const user = req.user as any;

    const outletId = requireSelectedOutletId(req);

    return this.floorAreasService.update(
      user.businessId,
      outletId,
      id,
      dto,
    );
  }
}