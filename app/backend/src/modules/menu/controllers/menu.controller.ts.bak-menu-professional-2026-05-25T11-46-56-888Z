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
import { CreateMenuCategoryDto } from '../dto/create-menu-category.dto';
import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';
import { CreateMenuItemDto } from '../dto/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/update-menu-item.dto';

import { Request } from 'express';

import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { MenuService } from '../services/menu.service';

@Controller('menu')
@UseGuards(JwtAuthGuard)
export class MenuController {
  constructor(private readonly menuService: MenuService) {}
@Get('categories')
findCategories(@Req() req: Request) {
  const user = req.user as any;

  return this.menuService.findCategories(
    user.businessId,
  );
}

@UseGuards(RolesGuard)
@Roles('OWNER', 'MANAGER')
@Post('categories')
createCategory(
  @Req() req: Request,
  @Body() dto: CreateMenuCategoryDto,
) {
  const user = req.user as any;

  return this.menuService.createCategory(
    user.businessId,
    dto,
  );
}

@UseGuards(RolesGuard)
@Roles('OWNER', 'MANAGER')
@Patch('categories/:id')
updateCategory(
  @Req() req: Request,
  @Param('id') id: string,
  @Body() dto: UpdateMenuCategoryDto,
) {
  const user = req.user as any;

  return this.menuService.updateCategory(
    user.businessId,
    id,
    dto,
  );
}
  @Get('departments')
  findDepartments(@Req() req: Request) {
    const user = req.user as any;

    return this.menuService.findDepartments(user.businessId);
  }

  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Post('departments/ensure-defaults')
  ensureDefaultDepartments(@Req() req: Request) {
    const user = req.user as any;

    return this.menuService.ensureDefaultDepartments(
      user.businessId,
    );
  }
  @Get('items')
findItems(@Req() req: Request) {
  const user = req.user as any;

  return this.menuService.findItems(user.businessId);
}

@Get('pos-items')
findPOSItems(@Req() req: Request) {
  const user = req.user as any;

  return this.menuService.findPOSItems(user.businessId);
}

@UseGuards(RolesGuard)
@Roles('OWNER', 'MANAGER')
@Post('items')
createItem(
  @Req() req: Request,
  @Body() dto: CreateMenuItemDto,
) {
  const user = req.user as any;

  return this.menuService.createItem(
    user.businessId,
    dto,
  );
}

@UseGuards(RolesGuard)
@Roles('OWNER', 'MANAGER')
@Patch('items/:id')
updateItem(
  @Req() req: Request,
  @Param('id') id: string,
  @Body() dto: UpdateMenuItemDto,
) {
  const user = req.user as any;

  return this.menuService.updateItem(
    user.businessId,
    id,
    dto,
  );
}

@UseGuards(RolesGuard)
@Roles('OWNER', 'MANAGER')
@Delete('items/:id')
softDeleteItem(
  @Req() req: Request,
  @Param('id') id: string,
) {
  const user = req.user as any;

  return this.menuService.softDeleteItem(
    user.businessId,
    id,
  );
}
}