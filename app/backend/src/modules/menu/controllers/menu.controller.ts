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
import { CreateMenuCategoryDto } from '../dto/create-menu-category.dto';
import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';
import { CreateMenuTypeDto } from '../dto/create-menu-type.dto';
import { UpdateMenuTypeDto } from '../dto/update-menu-type.dto';
import { CreateMenuItemDto } from '../dto/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/update-menu-item.dto';
import { MenuService } from '../services/menu.service';
@Controller('menu')
@UseGuards(JwtAuthGuard)
export class MenuController {
  constructor(private readonly menuService: MenuService) {}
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
    return this.menuService.ensureDefaultDepartments(user.businessId);
  }
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Post('departments')
  createDepartment(@Req() req: Request, @Body() dto: any) {
    const user = req.user as any;
    return this.menuService.createDepartment(user.businessId, dto);
  }
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Patch('departments/:id')
  updateDepartment(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: any,
  ) {
    const user = req.user as any;
    return this.menuService.updateDepartment(user.businessId, id, dto);
  }
  @Get('categories')
  findCategories(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.findCategories(user.businessId);
  }
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Post('categories')
  createCategory(
    @Req() req: Request,
    @Body() dto: CreateMenuCategoryDto,
  ) {
    const user = req.user as any;
    return this.menuService.createCategory(user.businessId, dto);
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
    return this.menuService.updateCategory(user.businessId, id, dto);
  }
  @Get('types')
  findTypes(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.findTypes(user.businessId);
  }
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Post('types')
  createType(
    @Req() req: Request,
    @Body() dto: CreateMenuTypeDto,
  ) {
    const user = req.user as any;
    return this.menuService.createType(user.businessId, dto);
  }
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Patch('types/:id')
  updateType(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMenuTypeDto,
  ) {
    const user = req.user as any;
    return this.menuService.updateType(user.businessId, id, dto);
  }
  @Get('items/trash')
  findTrashedItems(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.findTrashedItems(user.businessId);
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
    return this.menuService.createItem(user.businessId, dto);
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
    return this.menuService.updateItem(user.businessId, id, dto);
  }
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Delete('items/:id')
  softDeleteItem(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const user = req.user as any;
    return this.menuService.softDeleteItem(user.businessId, id);
  }
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'MANAGER')
  @Patch('items/:id/restore')
  restoreItem(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const user = req.user as any;
    return this.menuService.restoreItem(user.businessId, id);
  }
}
