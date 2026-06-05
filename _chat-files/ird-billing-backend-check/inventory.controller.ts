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
import { Request } from 'express';
import { JwtAuthGuard } from '../../../auth/jwt-auth.guard';
import { Roles } from '../../../common/decorators/roles.decorator';
import { RolesGuard } from '../../../common/guards/roles.guard';
import {
  CreateInventoryItemDto,
  CreateInventoryUnitDto,
  CreateManagedSettingDto,
  CreateRecipeIngredientDto,
  CreateSupplierDto,
  StockActionDto,
  UpdateInventoryItemDto,
  UpdateInventoryUnitDto,
  UpdateManagedSettingDto,
  UpdateRecipeIngredientDto,
  UpdateSupplierDto,
  InventorySection,
} from '../dto/inventory.dto';
import { InventoryService } from '../services/inventory.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('inventory')
@UseGuards(JwtAuthGuard, RolesGuard)
export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  @Post('setup/ensure-defaults')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  ensureDefaults(@Req() req: AuthRequest) {
    return this.inventoryService.ensureDefaults(req.user.businessId);
  }

  @Get('summary')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  summary(@Req() req: AuthRequest) {
    return this.inventoryService.summary(req.user.businessId);
  }

  @Get('categories')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  categories(@Req() req: AuthRequest) {
    return this.inventoryService.categories(req.user.businessId);
  }

  @Post('categories')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  createCategory(@Req() req: AuthRequest, @Body() dto: CreateManagedSettingDto) {
    return this.inventoryService.createCategory(req.user.businessId, dto);
  }

  @Patch('categories/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateCategory(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateManagedSettingDto) {
    return this.inventoryService.updateCategory(req.user.businessId, id, dto);
  }

  @Get('item-types')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  itemTypes(@Req() req: AuthRequest) {
    return this.inventoryService.itemTypes(req.user.businessId);
  }

  @Post('item-types')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  createItemType(@Req() req: AuthRequest, @Body() dto: CreateManagedSettingDto) {
    return this.inventoryService.createItemType(req.user.businessId, dto);
  }

  @Patch('item-types/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateItemType(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateManagedSettingDto) {
    return this.inventoryService.updateItemType(req.user.businessId, id, dto);
  }

  @Get('locations')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  locations(@Req() req: AuthRequest) {
    return this.inventoryService.locations(req.user.businessId);
  }

  @Post('locations')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  createLocation(@Req() req: AuthRequest, @Body() dto: CreateManagedSettingDto) {
    return this.inventoryService.createLocation(req.user.businessId, dto);
  }

  @Patch('locations/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateLocation(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateManagedSettingDto) {
    return this.inventoryService.updateLocation(req.user.businessId, id, dto);
  }  @Get('units')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  units(@Req() req: AuthRequest) {
    return this.inventoryService.units(req.user.businessId);
  }
  @Post('units')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  createUnit(@Req() req: AuthRequest, @Body() dto: CreateInventoryUnitDto) {
    return this.inventoryService.createUnit(req.user.businessId, dto);
  }
  @Patch('units/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateUnit(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateInventoryUnitDto,
  ) {
    return this.inventoryService.updateUnit(req.user.businessId, id, dto);
  }

  @Get('stock-action-reasons')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  stockActionReasons(@Req() req: AuthRequest) {
    return this.inventoryService.stockActionReasons(req.user.businessId);
  }

  @Post('stock-action-reasons')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  createStockActionReason(@Req() req: AuthRequest, @Body() dto: CreateManagedSettingDto) {
    return this.inventoryService.createStockActionReason(req.user.businessId, dto);
  }
  @Patch('stock-action-reasons/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateStockActionReason(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateManagedSettingDto,
  ) {
    return this.inventoryService.updateStockActionReason(req.user.businessId, id, dto);
  }

  @Get('suppliers')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  suppliers(@Req() req: AuthRequest) {
    return this.inventoryService.suppliers(req.user.businessId);
  }

  @Post('suppliers')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
createSupplier(@Req() req: AuthRequest, @Body() dto: CreateSupplierDto) {
  return this.inventoryService.createSupplier(req.user.businessId, dto);
}

  @Patch('suppliers/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateSupplier(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateSupplierDto) {
    return this.inventoryService.updateSupplier(req.user.businessId, id, dto);
  }

  @Get('items')
items(
  @Req() req: AuthRequest,
  @Query('section') section?: string,
  @Query('includeTrashed') includeTrashed?: string,
) {
  const allowedSections: Array<InventorySection | 'All'> = [
    'All',
    'Kitchen',
    'Bar',
    'Store',
    'General',
  ];

  const safeSection = allowedSections.includes(section as InventorySection | 'All')
    ? (section as InventorySection | 'All')
    : undefined;

  return this.inventoryService.items(req.user.businessId, {
    section: safeSection,
    includeTrashed: includeTrashed === 'true',
  });
}

  @Post('items')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
createItem(@Req() req: AuthRequest, @Body() dto: CreateInventoryItemDto) {
  return this.inventoryService.createItem(req.user.businessId, dto);
}
@Get('items/low-stock')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
lowStockItems(@Req() req: AuthRequest) {
  return this.inventoryService.lowStockItems(req.user.businessId);
}

@Get('items/out-of-stock')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
outOfStockItems(@Req() req: AuthRequest) {
  return this.inventoryService.outOfStockItems(req.user.businessId);
}

  @Patch('items/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateItem(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateInventoryItemDto) {
    return this.inventoryService.updateItem(req.user.businessId, id, dto);
  }

  @Post('items/:id/trash')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  trashItem(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.trashItem(req.user.businessId, id);
  }

  @Delete('items/:id')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
deleteItem(@Req() req: AuthRequest, @Param('id') id: string) {
  return this.inventoryService.deleteItem(req.user.businessId, id);
}
@Patch('items/:id/restore')
@Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
restoreItem(@Req() req: AuthRequest, @Param('id') id: string) {
  return this.inventoryService.restoreItem(req.user.businessId, id);
}
  @Post('stock-actions')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  stockAction(@Req() req: AuthRequest, @Body() dto: StockActionDto) {
    return this.inventoryService.stockAction(req.user.businessId, req.user.userId, dto);
  }

  @Get('batches')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
batches(@Req() req: AuthRequest, @Query('itemId') itemId?: string) {
  return this.inventoryService.batches(req.user.businessId, itemId);
}
@Get('expiry-alerts')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
expiryAlerts(@Req() req: AuthRequest, @Query('days') days?: string) {
  const safeDays = days ? Number(days) : 30;

  return this.inventoryService.expiryAlerts(
    req.user.businessId,
    Number.isFinite(safeDays) && safeDays > 0 ? safeDays : 30,
  );
}
  @Get('movements')
@Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
movements(@Req() req: AuthRequest, @Query('itemId') itemId?: string) {
  return this.inventoryService.movements(req.user.businessId, itemId);
}

  @Get('recipes')
  @Roles('OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT')
  recipes(@Req() req: AuthRequest, @Query('menuItemId') menuItemId?: string) {
    return this.inventoryService.recipes(req.user.businessId, menuItemId);
  }

  @Post('recipes')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  createRecipe(@Req() req: AuthRequest, @Body() dto: CreateRecipeIngredientDto) {
    return this.inventoryService.createRecipe(req.user.businessId, dto);
  }

  @Patch('recipes/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  updateRecipe(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateRecipeIngredientDto) {
    return this.inventoryService.updateRecipe(req.user.businessId, id, dto);
  }

  @Delete('recipes/:id')
  @Roles('OWNER', 'MANAGER', 'ACCOUNTANT')
  deleteRecipe(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.deleteRecipe(req.user.businessId, id);
  }
}