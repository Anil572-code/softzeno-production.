import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { PlatformModuleKey } from "@prisma/client";
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { ModuleEntitlement } from "../../../common/decorators/module-entitlement.decorator";
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
import { ModuleEntitlementGuard } from "../../../common/guards/module-entitlement.guard";
import { CreateMenuCategoryDto } from '../dto/create-menu-category.dto';
import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';
import { CreateMenuTypeDto } from '../dto/create-menu-type.dto';
import { UpdateMenuTypeDto } from '../dto/update-menu-type.dto';
import { CreateMenuItemDto } from '../dto/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/update-menu-item.dto';
import { MenuItemsQueryDto } from '../dto/menu-items-query.dto';
import { UpdateMenuItemTaxClassificationDto } from '../dto/update-menu-item-tax-classification.dto';
import {
  AdoptMenuItemFromOutletDto,
  CreateCustomHsClassificationDto,
  CreateMenuItemEditorDto,
  UpdateMenuItemEditorDto,
  UpdateMenuItemOutletDistributionDto,
} from '../dto/save-menu-item-editor.dto';
import {
  CreateProductionDepartmentDto,
  DeleteProductionDepartmentDto,
  UpdateProductionDepartmentDto,
} from '../dto/production-department.dto';
import { MenuService } from '../services/menu.service';
import { requireSelectedOutletId } from '../../../common/utils/selected-outlet.util';
import {
  MenuTrashMutationDto,
  MenuTrashQueryDto,
} from '../dto/menu-trash.dto';
@ModuleEntitlement(PlatformModuleKey.MENU)
@Controller('menu')
@UseGuards(JwtAuthGuard, ModuleEntitlementGuard, PermissionsGuard)
export class MenuController {
  constructor(private readonly menuService: MenuService) {}
  @Permissions("menu.view")
  @Get('departments')
  findDepartments(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.findDepartments(user.businessId);
  }
  @Permissions("menu.department.manage")
  @Post('departments/ensure-defaults')
  ensureDefaultDepartments(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.ensureDefaultDepartments(user.businessId);
  }
  @Permissions("menu.department.manage")
  @Post('departments')
  createDepartment(
    @Req() req: Request,
    @Body() dto: CreateProductionDepartmentDto,
  ) {
    const user = req.user as any;
    return this.menuService.createDepartment(user.businessId, dto, user);
  }
  @Permissions("menu.department.manage")
  @Patch('departments/:id')
  updateDepartment(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateProductionDepartmentDto,
  ) {
    const user = req.user as any;
    return this.menuService.updateDepartment(user.businessId, id, dto, user);
  }
  @Permissions("menu.department.manage")
  @Delete('departments/:id')
  deleteDepartment(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: DeleteProductionDepartmentDto,
  ) {
    const user = req.user as any;
    return this.menuService.deleteDepartment(user.businessId, id, dto, user);
  }
  @Permissions("menu.department.manage")
  @Patch('departments/:id/restore')
  restoreDepartment(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: MenuTrashMutationDto,
  ) {
    const user = req.user as any;
    return this.menuService.restoreMenuTrashRecord(
      user.businessId,
      'DEPARTMENTS',
      id,
      dto,
      user,
    );
  }

  @Permissions("menu.view")
  @Get('categories')
  findCategories(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.findCategories(user.businessId);
  }
  @Permissions("menu.category.manage")
  @Post('categories')
  createCategory(
    @Req() req: Request,
    @Body() dto: CreateMenuCategoryDto,
  ) {
    const user = req.user as any;
    return this.menuService.createCategory(user.businessId, dto, user);
  }
  @Permissions("menu.category.manage")
  @Patch('categories/:id')
  updateCategory(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMenuCategoryDto,
  ) {
    const user = req.user as any;
    return this.menuService.updateCategory(user.businessId, id, dto, user);
  }
  @Permissions("menu.category.manage")
  @Delete('categories/:id')
  deleteCategory(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: MenuTrashMutationDto,
  ) {
    const user = req.user as any;
    return this.menuService.deleteCategory(user.businessId, id, dto, user);
  }

  @Permissions("menu.category.manage")
  @Patch('categories/:id/restore')
  restoreCategory(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: MenuTrashMutationDto,
  ) {
    const user = req.user as any;
    return this.menuService.restoreMenuTrashRecord(
      user.businessId,
      'CATEGORIES',
      id,
      dto,
      user,
    );
  }

  @Permissions("menu.view")
  @Get('types')
  findTypes(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.findTypes(user.businessId);
  }
  @Permissions("menu.category.manage")
  @Post('types')
  createType(
    @Req() req: Request,
    @Body() dto: CreateMenuTypeDto,
  ) {
    const user = req.user as any;
    return this.menuService.createType(user.businessId, dto, user);
  }
  @Permissions("menu.category.manage")
  @Patch('types/:id')
  updateType(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMenuTypeDto,
  ) {
    const user = req.user as any;
    return this.menuService.updateType(user.businessId, id, dto, user);
  }
  @Permissions("menu.category.manage")
  @Delete('types/:id')
  deleteType(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: MenuTrashMutationDto,
  ) {
    const user = req.user as any;
    return this.menuService.deleteType(user.businessId, id, dto, user);
  }

  @Permissions("menu.category.manage")
  @Patch('types/:id/restore')
  restoreType(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: MenuTrashMutationDto,
  ) {
    const user = req.user as any;
    return this.menuService.restoreMenuTrashRecord(
      user.businessId,
      'TYPES',
      id,
      dto,
      user,
    );
  }

  @Permissions("menu.view")
  @Get('trash/register')
  findMenuTrashRegister(
    @Req() req: Request,
    @Query() query: MenuTrashQueryDto,
  ) {
    const user = req.user as any;
    return this.menuService.findMenuTrashRegister(user.businessId, query);
  }

  @Permissions("menu.view")
  @Get('items/trash/register')
  findTrashedItemsRegister(
    @Req() req: Request,
    @Query() query: MenuItemsQueryDto,
  ) {
    const user = req.user as any;
    const outletId = requireSelectedOutletId(req);
    return this.menuService.findTrashedItemsRegister(
      user.businessId,
      outletId,
      query,
    );
  }
  @Permissions("menu.view")
  @Get('items/trash')
  findTrashedItems(@Req() req: Request) {
    const user = req.user as any;
    const outletId = requireSelectedOutletId(req);
    return this.menuService.findTrashedItems(user.businessId, outletId);
  }
  @Permissions("menu.view")
  @Get('hs-classifications')
  searchHsClassifications(
    @Req() req: Request,
    @Query('search') search?: string,
    @Query('take') take?: string,
    @Query('catalogueScope') catalogueScope?: string,
  ) {
    return this.menuService.searchHsClassifications(
      req.user as any,
      search,
      take,
      catalogueScope,
    );
  }

  @Permissions("menu.item.manage")
  @Post('hs-classifications/custom')
  createCustomHsClassification(
    @Req() req: Request,
    @Body() dto: CreateCustomHsClassificationDto,
  ) {
    return this.menuService.createCustomHsClassification(
      req.user as any,
      dto,
    );
  }

  @Permissions("menu.view")
  @Get('items/register')
  findItemsRegister(
    @Req() req: Request,
    @Query() query: MenuItemsQueryDto,
  ) {
    const user = req.user as any;
    const outletId = requireSelectedOutletId(req);
    return this.menuService.findItemsRegister(
      user.businessId,
      outletId,
      query,
    );
  }
  @Permissions("menu.view")
  @Get('items')
  findItems(@Req() req: Request) {
    const user = req.user as any;
    const outletId = requireSelectedOutletId(req);
    return this.menuService.findItems(user.businessId, outletId);
  }
  @Permissions("pos.view")
  @Get('pos-items')
  findPOSItems(@Req() req: Request) {
    const user = req.user as any;
    const outletId = requireSelectedOutletId(req);
    return this.menuService.findPOSItems(user.businessId, outletId);
  }
  @Permissions('menu.view')
  @Get('items/tax-classification/summary')
  taxClassificationSummary(@Req() req: Request) {
    const user = req.user as any;
    return this.menuService.getTaxClassificationSummary(user.businessId);
  }
  @Permissions('menu.view')
  @Get('items/:id/tax-classification/history')
  itemTaxClassificationHistory(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    return this.menuService.getItemTaxClassificationHistory(
      req.user as any,
      id,
    );
  }
  @Permissions('menu.view', 'menu.taxClassification.manage')
  @Patch('items/:id/tax-classification')
  updateItemTaxClassification(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMenuItemTaxClassificationDto,
  ) {
    return this.menuService.updateItemTaxClassification(
      req.user as any,
      id,
      dto,
    );
  }
  @Permissions("menu.item.manage")
  @Post('items/editor')
  createItemFromEditor(
    @Req() req: Request,
    @Body() dto: CreateMenuItemEditorDto,
  ) {
    return this.menuService.createItemFromEditor(
      req.user as any,
      requireSelectedOutletId(req),
      dto,
    );
  }
  @Permissions("menu.item.manage")
  @Patch('items/:id/editor')
  updateItemFromEditor(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMenuItemEditorDto,
  ) {
    return this.menuService.updateItemFromEditor(
      req.user as any,
      requireSelectedOutletId(req),
      id,
      dto,
    );
  }

  @Permissions("menu.item.manage")
  @Get('items/adoption-catalog')
  getOutletAdoptionCatalog(
    @Req() req: Request,
    @Query('sourceOutletId') sourceOutletId?: string,
  ) {
    return this.menuService.getOutletAdoptionCatalog(
      req.user as any,
      requireSelectedOutletId(req),
      sourceOutletId,
    );
  }

  @Permissions("menu.item.manage")
  @Post('items/:id/adopt-from-outlet')
  adoptItemFromOutlet(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: AdoptMenuItemFromOutletDto,
  ) {
    return this.menuService.adoptItemFromOutlet(
      req.user as any,
      requireSelectedOutletId(req),
      id,
      dto,
    );
  }

  @Permissions("menu.item.manage", "menu.outlets.manage")
  @Get('items/:id/outlet-distribution')
  getItemOutletDistribution(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    return this.menuService.getItemOutletDistribution(
      req.user as any,
      requireSelectedOutletId(req),
      id,
    );
  }

  @Permissions("menu.item.manage", "menu.outlets.manage")
  @Patch('items/:id/outlet-distribution')
  updateItemOutletDistribution(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMenuItemOutletDistributionDto,
  ) {
    return this.menuService.updateItemOutletDistribution(
      req.user as any,
      requireSelectedOutletId(req),
      id,
      dto,
    );
  }
  @Permissions("menu.item.manage")
  @Post('items')
  createItem(
    @Req() req: Request,
    @Body() dto: CreateMenuItemDto,
  ) {
    const user = req.user as any;
    return this.menuService.createItem(user.businessId, dto, user);
  }
  @Permissions("menu.item.manage")
  @Patch('items/:id')
  updateItem(
    @Req() req: Request,
    @Param('id') id: string,
    @Body() dto: UpdateMenuItemDto,
  ) {
    const user = req.user as any;
    return this.menuService.updateItem(user.businessId, id, dto, user);
  }
  @Permissions("menu.item.manage")
  @Delete('items/:id')
  softDeleteItem(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const user = req.user as any;
    return this.menuService.softDeleteItem(user.businessId, id, user);
  }
  @Permissions("menu.item.manage")
  @Patch('items/:id/restore')
  restoreItem(
    @Req() req: Request,
    @Param('id') id: string,
  ) {
    const user = req.user as any;
    return this.menuService.restoreItem(user.businessId, id, user);
  }
}
