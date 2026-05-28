import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { Request } from 'express';

import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { CreateTableDto } from '../dto/create-table.dto';
import { UpdateTableDto } from '../dto/update-table.dto';
import { TablesService } from '../services/tables.service';
import { CreateTableAreaDto } from "../dto/areas/create-table-area.dto";
import { UpdateTableAreaDto } from "../dto/areas/update-table-area.dto";

@Controller('tables')
@UseGuards(JwtAuthGuard)
export class TablesController {
  constructor(private readonly tablesService: TablesService) {}

  @Get()
  findAll(@Req() req: Request) {
    const user = req.user as any;

    return this.tablesService.findAll(user.businessId);
  }

  @Get('area/:areaId')
  findByArea(
    @Req() req: Request,
    @Param('areaId') areaId: string,
  ) {
    const user = req.user as any;

    return this.tablesService.findByArea(
      user.businessId,
      areaId,
    );
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Post()
  create(
    @Req() req: Request,
    @Body() dto: CreateTableDto,
  ) {
    const user = req.user as any;

    return this.tablesService.create(
      user.businessId,
      dto,
    );
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER', 'CASHIER')
  @Patch(':id')
  update(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateTableDto,
  ) {
    const user = req.user as any;

    return this.tablesService.update(
      user.businessId,
      id,
      dto,
    );
  }
  @Delete(":id")
remove(@Param("id") id: string, @Req() req: any) {
  return this.tablesService.remove(id, req.user);
}
@Get("/areas")
findAreas(@Req() req: any) {
  return this.tablesService.findAreas(req.user);
}

@Post("/areas")
createArea(@Body() dto: CreateTableAreaDto, @Req() req: any) {
  return this.tablesService.createArea(dto, req.user);
}

@Patch("/areas/:id")
updateArea(
  @Param("id") id: string,
  @Body() dto: UpdateTableAreaDto,
  @Req() req: any,
) {
  return this.tablesService.updateArea(id, dto, req.user);
}

@Delete("/areas/:id")
deleteArea(@Param("id") id: string, @Req() req: any) {
  return this.tablesService.deleteArea(id, req.user);
}
}