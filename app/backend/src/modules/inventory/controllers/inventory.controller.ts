// INV_E2C_UAT1_R2_STOCK_DOCUMENT_WORKSPACE_TIME_AUTHORITY

import {
  Body,
  Controller,
  ConflictException,
  ForbiddenException,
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
import { PlatformModuleKey } from '@prisma/client';
import { ModuleEntitlement } from '../../../common/decorators/module-entitlement.decorator';
import { ModuleEntitlementGuard } from '../../../common/guards/module-entitlement.guard';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { PermissionsGuard } from '../../../common/guards/permissions.guard';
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
  CreateInventoryStoreDto,
  UpdateInventoryStoreDto,
  CreateInventoryUnitConversionDto,
  UpdateInventoryUnitConversionDto,
  CreateInventoryPackProfileDto,
  UpdateInventoryPackProfileDto,
  AssignInventoryPackProfileDto,
  ConvertInventoryQuantityDto,
  CreateInventoryStockDocumentDto,
  UpdateInventoryStockDocumentDto,
  InventoryDocumentActionDto,
  CreateStockCountDto,
  UpdateStockCountLineDto,
  StockCountActionDto,
  UpdateInventoryWorkflowPolicyDto,
  AssignInventoryPrimaryStoreDto,
  AdoptInventoryItemFromOutletDto,
  UpdateInventoryReorderPolicyDto,
  InventorySection,
} from '../dto/inventory.dto';
import {
  InventoryBatchesRegisterQueryDto,
  InventoryItemsRegisterQueryDto,
  InventoryMovementsRegisterQueryDto,
} from '../dto/inventory-register-query.dto';
import { InventoryService } from '../services/inventory.service';
import { InventoryAuthorityService } from '../services/inventory-authority.service';
import { InventoryRealtimeService } from '../services/inventory-realtime.service';

type AuthRequest = Request & {
  user: {
    userId: string;
    email: string;
    role: string;
    businessId: string;
  };
};

@Controller('inventory')
@UseGuards(JwtAuthGuard, PermissionsGuard, ModuleEntitlementGuard)
@ModuleEntitlement(PlatformModuleKey.INVENTORY)
@Permissions('inventory.view')
export class InventoryController {
  constructor(
    private readonly inventoryService: InventoryService,
    private readonly inventoryAuthority: InventoryAuthorityService,
    private readonly inventoryRealtime: InventoryRealtimeService,
  ) {}

  private actor(req: AuthRequest) {
    return {
      userId: req.user.userId,
      email: req.user.email,
      role: req.user.role,
    };
  }

  private outletId(req: AuthRequest) {
    const raw =
      req.headers['x-softzeno-outlet-id'] ||
      req.headers['x-outlet-id'];
    return Array.isArray(raw) ? raw[0] : raw || null;
  }

  // LANE_C_MO_V101_BACKEND_CURRENT_OUTLET_FAIL_CLOSED
  private requiredOutletId(
    req: AuthRequest,
    requestedOutletId?: string | null,
  ) {
    const selectedOutletId = this.outletId(req);
    if (!selectedOutletId) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_REQUIRED',
        message: 'Choose an authorized outlet Work Context before using operational Inventory.',
      });
    }
    if (
      requestedOutletId &&
      requestedOutletId !== selectedOutletId
    ) {
      throw new ForbiddenException({
        code: 'INVENTORY_CURRENT_OUTLET_MISMATCH',
        message: 'The requested Inventory outlet does not match the current Work Context.',
        selectedOutletId,
        requestedOutletId,
      });
    }
    return selectedOutletId;
  }

  @Post('setup/ensure-defaults')
  @Permissions('inventory.store.manage')
  ensureDefaults(@Req() req: AuthRequest) {
    return this.inventoryService.ensureDefaults(
      req.user.businessId,
      this.requiredOutletId(req),
    );
  }

  @Get('summary')
  summary(@Req() req: AuthRequest) {
    return this.inventoryService.summary(
      req.user.businessId,
      this.requiredOutletId(req),
    );
  }

  @Get('live-change')
  liveChange(
    @Req() req: AuthRequest,
    @Query('since') since?: string,
  ) {
    return this.inventoryRealtime.waitForChange(
      req.user.businessId,
      since,
    );
  }

  @Get('operational-governance')
  operationalGovernance(@Req() req: AuthRequest) {
    return this.inventoryService.operationalGovernance(
      req.user.businessId,
      this.requiredOutletId(req),
    );
  }

  @Patch('items/:id/primary-store')
  @Permissions('inventory.item.manage')
  assignPrimaryStore(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssignInventoryPrimaryStoreDto,
  ) {
    return this.inventoryService.assignPrimaryStore(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Patch('items/:id/reorder-policies/:locationId')
  @Permissions('inventory.item.manage')
  updateReorderPolicy(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('locationId') locationId: string,
    @Body() dto: UpdateInventoryReorderPolicyDto,
  ) {
    return this.inventoryService.upsertReorderPolicy(
      req.user.businessId,
      id,
      locationId,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Get('categories')
  categories(@Req() req: AuthRequest) {
    return this.inventoryService.categories(req.user.businessId);
  }

  @Post('categories')
  @Permissions('inventory.item.manage')
  createCategory(@Req() req: AuthRequest, @Body() dto: CreateManagedSettingDto) {
    return this.inventoryService.createCategory(req.user.businessId, dto);
  }

  @Patch('categories/:id')
  @Permissions('inventory.item.manage')
  updateCategory(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateManagedSettingDto) {
    return this.inventoryService.updateCategory(req.user.businessId, id, dto);
  }

  @Get('categories/:id/lifecycle')
  categoryLifecycle(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.categoryLifecycle(req.user.businessId, id);
  }

  @Post('categories/:id/trash')
  @Permissions('inventory.item.manage')
  trashCategory(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.trashCategory(req.user.businessId, id);
  }

  @Post('categories/:id/restore')
  @Permissions('inventory.item.manage')
  restoreCategory(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.restoreCategory(req.user.businessId, id);
  }

  @Delete('categories/:id')
  @Permissions('inventory.item.manage')
  deleteCategory(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.deleteCategory(req.user.businessId, id);
  }

  @Get('item-types')
  itemTypes(@Req() req: AuthRequest) {
    return this.inventoryService.itemTypes(req.user.businessId);
  }

  @Post('item-types')
  @Permissions('inventory.item.manage')
  createItemType(@Req() req: AuthRequest, @Body() dto: CreateManagedSettingDto) {
    return this.inventoryService.createItemType(req.user.businessId, dto);
  }

  @Patch('item-types/:id')
  @Permissions('inventory.item.manage')
  updateItemType(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateManagedSettingDto) {
    return this.inventoryService.updateItemType(req.user.businessId, id, dto);
  }

  @Get('item-types/:id/lifecycle')
  itemTypeLifecycle(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.itemTypeLifecycle(req.user.businessId, id);
  }

  @Post('item-types/:id/trash')
  @Permissions('inventory.item.manage')
  trashItemType(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.trashItemType(req.user.businessId, id);
  }

  @Post('item-types/:id/restore')
  @Permissions('inventory.item.manage')
  restoreItemType(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.restoreItemType(req.user.businessId, id);
  }

  @Delete('item-types/:id')
  @Permissions('inventory.item.manage')
  deleteItemType(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.deleteItemType(req.user.businessId, id);
  }

  @Get('locations')
  locations(@Req() req: AuthRequest) {
    return this.inventoryService.locations(
      req.user.businessId,
      this.requiredOutletId(req),
    );
  }

  @Post('locations')
  @Permissions('inventory.store.manage')
  createLocation(@Req() req: AuthRequest, @Body() dto: CreateManagedSettingDto) {
    return this.inventoryService.createLocation(
      req.user.businessId,
      dto,
      this.requiredOutletId(req),
    );
  }

  @Patch('locations/:id')
  @Permissions('inventory.store.manage')
  updateLocation(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateManagedSettingDto) {
    return this.inventoryService.updateLocation(
      req.user.businessId,
      id,
      dto,
      this.requiredOutletId(req),
    );
  }  @Get('units')
  units(@Req() req: AuthRequest) {
    return this.inventoryService.units(req.user.businessId);
  }
  @Post('units')
  @Permissions('inventory.store.manage')
  createUnit(@Req() req: AuthRequest, @Body() dto: CreateInventoryUnitDto) {
    return this.inventoryService.createUnit(req.user.businessId, dto);
  }
  @Patch('units/:id')
  @Permissions('inventory.store.manage')
  updateUnit(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateInventoryUnitDto,
  ) {
    return this.inventoryService.updateUnit(req.user.businessId, id, dto);
  }

  @Get('units/:id/lifecycle')
  unitLifecycle(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.unitLifecycle(req.user.businessId, id);
  }

  @Post('units/:id/trash')
  @Permissions('inventory.store.manage')
  trashUnit(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.trashUnit(req.user.businessId, id);
  }

  @Post('units/:id/restore')
  @Permissions('inventory.store.manage')
  restoreUnit(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.restoreUnit(req.user.businessId, id);
  }

  @Delete('units/:id')
  @Permissions('inventory.store.manage')
  deleteUnit(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.deleteUnit(req.user.businessId, id);
  }

  @Get('stock-action-reasons')
  stockActionReasons(@Req() req: AuthRequest) {
    return this.inventoryService.stockActionReasons(req.user.businessId);
  }

  @Post('stock-action-reasons')
  @Permissions('inventory.adjustment.create')
  createStockActionReason(@Req() req: AuthRequest, @Body() dto: CreateManagedSettingDto) {
    return this.inventoryService.createStockActionReason(req.user.businessId, dto);
  }
  @Patch('stock-action-reasons/:id')
  @Permissions('inventory.adjustment.create')
  updateStockActionReason(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateManagedSettingDto,
  ) {
    return this.inventoryService.updateStockActionReason(req.user.businessId, id, dto);
  }

  @Get('stock-action-reasons/:id/lifecycle')
  stockActionReasonLifecycle(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.stockActionReasonLifecycle(req.user.businessId, id);
  }

  @Post('stock-action-reasons/:id/trash')
  @Permissions('inventory.adjustment.create')
  trashStockActionReason(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.trashStockActionReason(req.user.businessId, id);
  }

  @Post('stock-action-reasons/:id/restore')
  @Permissions('inventory.adjustment.create')
  restoreStockActionReason(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.restoreStockActionReason(req.user.businessId, id);
  }

  @Delete('stock-action-reasons/:id')
  @Permissions('inventory.adjustment.create')
  deleteStockActionReason(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.deleteStockActionReason(req.user.businessId, id);
  }

  @Get('master-trash')
  async masterTrash(@Req() req: AuthRequest) {
    const [master, authority] = await Promise.all([
      this.inventoryService.masterDataTrash(req.user.businessId),
      this.inventoryAuthority.masterDataTrash(
        req.user.businessId,
        this.requiredOutletId(req),
      ),
    ]);
    return { ...master, ...authority };
  }

  @Get('suppliers/overview')
  supplierOverview(@Req() req: AuthRequest) {
    return this.inventoryService.supplierOverview(
      req.user.businessId,
      this.requiredOutletId(req),
    );
  }

  @Get('suppliers')
  suppliers(@Req() req: AuthRequest) {
    return this.inventoryService.suppliers(req.user.businessId);
  }

  @Post('suppliers')
  @Permissions('inventory.supplier.manage')
createSupplier(@Req() _req: AuthRequest, @Body() _dto: CreateSupplierDto) {
  throw new ConflictException(
    'Supplier master is managed in Procurement. Create the supplier there so Inventory and Ledger reference the same identity.',
  );
}

  @Patch('suppliers/:id')
  @Permissions('inventory.supplier.manage')
  updateSupplier(@Req() _req: AuthRequest, @Param('id') _id: string, @Body() _dto: UpdateSupplierDto) {
    throw new ConflictException(
      'Supplier master is managed in Procurement. Update the supplier there so Inventory and Ledger stay synchronized.',
    );
  }

  @Get('items/trash/register')
  trashedItemsRegister(
    @Req() req: AuthRequest,
    @Query() query: InventoryItemsRegisterQueryDto,
  ) {
    return this.inventoryService.itemsRegister(
      req.user.businessId,
      query,
      true,
      this.requiredOutletId(req),
    );
  }

  @Get('items/register')
  itemsRegister(
    @Req() req: AuthRequest,
    @Query() query: InventoryItemsRegisterQueryDto,
  ) {
    return this.inventoryService.itemsRegister(
      req.user.businessId,
      query,
      false,
      this.requiredOutletId(req),
    );
  }

  @Get('items/outlet-adoption/catalog')
  @Permissions('inventory.item.manage')
  outletAdoptionCatalog(
    @Req() req: AuthRequest,
    @Query('sourceOutletId') sourceOutletId?: string,
  ) {
    return this.inventoryService.inventoryOutletAdoptionCatalog(
      req.user.businessId,
      this.requiredOutletId(req),
      this.actor(req),
      sourceOutletId,
    );
  }

  @Post('items/:id/adopt-from-outlet')
  @Permissions('inventory.item.manage')
  adoptItemFromOutlet(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AdoptInventoryItemFromOutletDto,
  ) {
    return this.inventoryService.adoptInventoryItemFromOutlet(
      req.user.businessId,
      id,
      this.requiredOutletId(req),
      dto,
      this.actor(req),
    );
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

  return this.inventoryService.items(
    req.user.businessId,
    {
      section: safeSection,
      includeTrashed: includeTrashed === 'true',
    },
    this.requiredOutletId(req),
  );
}

  @Post('items')
  @Permissions('inventory.item.manage', 'inventory.stockIn.create')
createItem(@Req() req: AuthRequest, @Body() dto: CreateInventoryItemDto) {
  return this.inventoryService.createItem(
    req.user.businessId,
    dto,
    this.actor(req),
    this.requiredOutletId(req),
  );
}
@Get('items/low-stock')
lowStockItems(@Req() req: AuthRequest) {
  return this.inventoryService.lowStockItems(
    req.user.businessId,
    this.requiredOutletId(req),
  );
}

@Get('items/out-of-stock')
outOfStockItems(@Req() req: AuthRequest) {
  return this.inventoryService.outOfStockItems(
    req.user.businessId,
    this.requiredOutletId(req),
  );
}

  @Get('items/:id/intelligence')
  itemIntelligence(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.itemIntelligence(
      req.user.businessId,
      id,
      this.requiredOutletId(req),
    );
  }

  @Patch('items/:id')
  @Permissions('inventory.item.manage')
  updateItem(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateInventoryItemDto) {
    return this.inventoryService.updateItem(
      req.user.businessId,
      id,
      dto,
      this.requiredOutletId(req),
    );
  }

  @Post('items/:id/trash')
  @Permissions('inventory.item.manage')
  trashItem(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.unassignItemFromOutlet(
      req.user.businessId,
      id,
      this.requiredOutletId(req),
      this.actor(req),
    );
  }

  @Get('items/:id/lifecycle')
  itemLifecycle(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.itemLifecycle(req.user.businessId, id);
  }

  @Delete('items/:id/permanent')
  @Permissions('inventory.item.manage')
  deleteItemPermanently(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.deleteItemPermanently(
      req.user.businessId,
      id,
      this.actor(req),
    );
  }

  @Delete('items/:id')
  @Permissions('inventory.item.manage')
deleteItem(@Req() req: AuthRequest, @Param('id') id: string) {
  return this.inventoryService.unassignItemFromOutlet(
    req.user.businessId,
    id,
    this.requiredOutletId(req),
    this.actor(req),
  );
}
@Patch('items/:id/restore')
  @Permissions('inventory.item.manage')
restoreItem(@Req() req: AuthRequest, @Param('id') id: string) {
  return this.inventoryService.restoreItem(req.user.businessId, id);
}
  @Post('stock-actions')
  stockAction(@Req() req: AuthRequest, @Body() dto: StockActionDto) {
    return this.inventoryAuthority.stockActionCompatibility(
      req.user.businessId,
      this.actor(req),
      dto,
    );
  }

  @Get('batches/register')
  batchesRegister(
    @Req() req: AuthRequest,
    @Query() query: InventoryBatchesRegisterQueryDto,
  ) {
    return this.inventoryService.batchesRegister(
      req.user.businessId,
      query,
      this.requiredOutletId(req),
    );
  }

  @Get('batches')
batches(@Req() req: AuthRequest, @Query('itemId') itemId?: string) {
  return this.inventoryService.batches(
    req.user.businessId,
    itemId,
    this.requiredOutletId(req),
  );
}
@Get('expiry-alerts')
expiryAlerts(@Req() req: AuthRequest, @Query('days') days?: string) {
  const safeDays = days ? Number(days) : 30;

  return this.inventoryService.expiryAlerts(
    req.user.businessId,
    Number.isFinite(safeDays) && safeDays > 0 ? safeDays : 30,
    this.requiredOutletId(req),
  );
}
  @Get('movements/register')
  movementsRegister(
    @Req() req: AuthRequest,
    @Query() query: InventoryMovementsRegisterQueryDto,
  ) {
    return this.inventoryService.movementsRegister(
      req.user.businessId,
      query,
      this.requiredOutletId(req),
    );
  }

  @Get('movements')
movements(@Req() req: AuthRequest, @Query('itemId') itemId?: string) {
  return this.inventoryService.movements(
    req.user.businessId,
    itemId,
    this.requiredOutletId(req),
  );
}

  @Get('recipes')
  recipes(@Req() req: AuthRequest, @Query('menuItemId') menuItemId?: string) {
    return this.inventoryService.recipes(req.user.businessId, menuItemId);
  }

  @Post('recipes')
  @Permissions('inventory.recipe.manage')
  createRecipe(@Req() req: AuthRequest, @Body() dto: CreateRecipeIngredientDto) {
    return this.inventoryService.createRecipe(req.user.businessId, dto);
  }

  @Patch('recipes/:id')
  @Permissions('inventory.recipe.manage')
  updateRecipe(@Req() req: AuthRequest, @Param('id') id: string, @Body() dto: UpdateRecipeIngredientDto) {
    return this.inventoryService.updateRecipe(req.user.businessId, id, dto);
  }

  @Delete('recipes/:id')
  @Permissions('inventory.recipe.manage')
  deleteRecipe(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryService.deleteRecipe(req.user.businessId, id);
  }

  @Get('authority/workflow-policy')
  workflowPolicy(@Req() req: AuthRequest) {
    return this.inventoryAuthority.workspacePolicy(
      req.user.businessId,
      this.requiredOutletId(req),
    );
  }

  @Get('authority/workspace-capabilities')
  workspaceCapabilities(@Req() req: AuthRequest) {
    return this.inventoryAuthority.workspaceCapabilities(
      req.user.businessId,
      this.requiredOutletId(req),
    );
  }

  @Patch('authority/workflow-policy')
  @Permissions('inventory.store.manage')
  updateWorkflowPolicy(
    @Req() req: AuthRequest,
    @Body() dto: UpdateInventoryWorkflowPolicyDto,
  ) {
    return this.inventoryAuthority.updateWorkflowPolicy(
      req.user.businessId,
      this.requiredOutletId(req),
      dto,
      this.actor(req),
    );
  }

  @Get('authority/stores')
  stores(@Req() req: AuthRequest, @Query('outletId') outletId?: string) {
    return this.inventoryAuthority.stores(
      req.user.businessId,
      this.requiredOutletId(req, outletId),
    );
  }

  @Post('authority/stores')
  @Permissions('inventory.store.manage')
  createStore(
    @Req() req: AuthRequest,
    @Body() dto: CreateInventoryStoreDto,
  ) {
    const selectedOutletId = this.requiredOutletId(req, dto.outletId);
    return this.inventoryAuthority.createStore(
      req.user.businessId,
      {
        ...dto,
        outletId: selectedOutletId,
        scope: 'OUTLET',
      },
      this.actor(req),
      selectedOutletId,
    );
  }

  @Patch('authority/stores/:id')
  @Permissions('inventory.store.manage')
  updateStore(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateInventoryStoreDto,
  ) {
    const selectedOutletId = this.requiredOutletId(req, dto.outletId);
    return this.inventoryAuthority.updateStore(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      selectedOutletId,
    );
  }

  @Get('authority/stores/:id/lifecycle')
  storeLifecycle(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.storeLifecycle(
      req.user.businessId,
      id,
      this.requiredOutletId(req),
    );
  }

  @Post('authority/stores/:id/trash')
  @Permissions('inventory.store.manage')
  trashStore(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.trashStore(
      req.user.businessId,
      id,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('authority/stores/:id/restore')
  @Permissions('inventory.store.manage')
  restoreStore(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.restoreStore(
      req.user.businessId,
      id,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Delete('authority/stores/:id')
  @Permissions('inventory.store.manage')
  deleteStore(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.deleteStore(
      req.user.businessId,
      id,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Get('authority/balances')
  balances(
    @Req() req: AuthRequest,
    @Query('locationId') locationId?: string,
    @Query('itemId') itemId?: string,
    @Query('outletId') outletId?: string,
  ) {
    return this.inventoryAuthority.balances(req.user.businessId, {
      locationId: locationId || null,
      itemId: itemId || null,
      outletId: this.requiredOutletId(req, outletId),
    });
  }

  @Get('authority/unit-conversions')
  unitConversions(
    @Req() req: AuthRequest,
    @Query('itemId') itemId?: string,
  ) {
    return this.inventoryAuthority.unitConversions(
      req.user.businessId,
      itemId || null,
    );
  }

  @Post('authority/unit-conversions')
  @Permissions('inventory.store.manage')
  upsertUnitConversion(
    @Req() req: AuthRequest,
    @Body() dto: CreateInventoryUnitConversionDto,
  ) {
    return this.inventoryAuthority.upsertUnitConversion(
      req.user.businessId,
      dto,
      this.actor(req),
    );
  }

  @Get('authority/unit-conversions/:id/lifecycle')
  unitConversionLifecycle(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.unitConversionLifecycle(
      req.user.businessId,
      id,
    );
  }

  @Patch('authority/unit-conversions/:id')
  @Permissions('inventory.store.manage')
  updateUnitConversion(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateInventoryUnitConversionDto,
  ) {
    return this.inventoryAuthority.updateUnitConversion(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
    );
  }

  @Post('authority/unit-conversions/:id/trash')
  @Permissions('inventory.store.manage')
  trashUnitConversion(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.trashUnitConversion(req.user.businessId, id, this.actor(req));
  }

  @Post('authority/unit-conversions/:id/restore')
  @Permissions('inventory.store.manage')
  restoreUnitConversion(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.restoreUnitConversion(req.user.businessId, id, this.actor(req));
  }

  @Delete('authority/unit-conversions/:id')
  @Permissions('inventory.store.manage')
  deleteUnitConversion(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.deleteUnitConversion(
      req.user.businessId,
      id,
      this.actor(req),
    );
  }

  @Get('authority/pack-profiles')
  packProfiles(@Req() req: AuthRequest) {
    return this.inventoryAuthority.packProfiles(req.user.businessId);
  }

  @Post('authority/pack-profiles')
  @Permissions('inventory.store.manage')
  createPackProfile(
    @Req() req: AuthRequest,
    @Body() dto: CreateInventoryPackProfileDto,
  ) {
    return this.inventoryAuthority.createPackProfile(
      req.user.businessId,
      dto,
      this.actor(req),
    );
  }

  @Get('authority/pack-profiles/:id/lifecycle')
  packProfileLifecycle(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.packProfileLifecycle(req.user.businessId, id);
  }

  @Patch('authority/pack-profiles/:id')
  @Permissions('inventory.store.manage')
  updatePackProfile(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateInventoryPackProfileDto,
  ) {
    return this.inventoryAuthority.updatePackProfile(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
    );
  }

  @Post('authority/pack-profiles/:id/assign')
  @Permissions('inventory.store.manage')
  assignPackProfile(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: AssignInventoryPackProfileDto,
  ) {
    return this.inventoryAuthority.assignPackProfile(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
    );
  }

  @Delete('authority/pack-profiles/:id/assignments/:itemId')
  @Permissions('inventory.store.manage')
  unassignPackProfile(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.inventoryAuthority.unassignPackProfile(
      req.user.businessId,
      id,
      itemId,
      this.actor(req),
    );
  }

  @Post('authority/pack-profiles/:id/trash')
  @Permissions('inventory.store.manage')
  trashPackProfile(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.trashPackProfile(
      req.user.businessId,
      id,
      this.actor(req),
    );
  }

  @Post('authority/pack-profiles/:id/restore')
  @Permissions('inventory.store.manage')
  restorePackProfile(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.restorePackProfile(
      req.user.businessId,
      id,
      this.actor(req),
    );
  }

  @Delete('authority/pack-profiles/:id')
  @Permissions('inventory.store.manage')
  deletePackProfile(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.deletePackProfile(
      req.user.businessId,
      id,
      this.actor(req),
    );
  }

  @Post('authority/unit-conversions/preview')
  previewUnitConversion(
    @Req() req: AuthRequest,
    @Body() dto: ConvertInventoryQuantityDto,
  ) {
    return this.inventoryAuthority.previewConversion(
      req.user.businessId,
      dto,
    );
  }

  @Get('authority/documents')
  documents(
    @Req() req: AuthRequest,
    @Query('status') status?: string,
    @Query('type') type?: string,
    @Query('locationId') locationId?: string,
    @Query('outletId') outletId?: string,
  ) {
    return this.inventoryAuthority.documents(req.user.businessId, {
      status: status || null,
      type: type || null,
      locationId: locationId || null,
      outletId: this.requiredOutletId(req, outletId),
    });
  }

  @Get('authority/documents/:id')
  document(@Req() req: AuthRequest, @Param('id') id: string) {
    return this.inventoryAuthority.document(
      req.user.businessId,
      id,
      this.requiredOutletId(req),
    );
  }

  @Post('authority/documents')
  createDocument(
    @Req() req: AuthRequest,
    @Body() dto: CreateInventoryStockDocumentDto,
  ) {
    return this.inventoryAuthority.createDocument(
      req.user.businessId,
      {
        ...dto,
        outletId: this.requiredOutletId(req, dto.outletId),
      },
      this.actor(req),
    );
  }

  @Patch('authority/documents/:id')
  updateDocument(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: UpdateInventoryStockDocumentDto,
  ) {
    return this.inventoryAuthority.updateDocument(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('authority/documents/:id/submit')
  submitDocument(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: InventoryDocumentActionDto,
  ) {
    return this.inventoryAuthority.submitDocument(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      { selectedOutletId: this.requiredOutletId(req) },
    );
  }

  @Post('authority/documents/:id/approve')
  approveDocument(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: InventoryDocumentActionDto,
  ) {
    return this.inventoryAuthority.approveDocument(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      { selectedOutletId: this.requiredOutletId(req) },
    );
  }

  @Post('authority/documents/:id/post')
  postDocument(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: InventoryDocumentActionDto,
  ) {
    return this.inventoryAuthority.postDocument(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('authority/documents/:id/cancel')
  cancelDocument(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: InventoryDocumentActionDto,
  ) {
    return this.inventoryAuthority.cancelDocument(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      { selectedOutletId: this.requiredOutletId(req) },
    );
  }

  @Post('authority/documents/:id/reverse')
  @Permissions('inventory.reversal.create')
  reverseDocument(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: InventoryDocumentActionDto,
  ) {
    return this.inventoryAuthority.reverseDocument(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Get('authority/stock-counts')
  stockCounts(
    @Req() req: AuthRequest,
    @Query('locationId') locationId?: string,
    @Query('outletId') outletId?: string,
  ) {
    return this.inventoryAuthority.stockCounts(
      req.user.businessId,
      locationId || null,
      this.requiredOutletId(req, outletId),
    );
  }

  @Get('authority/stock-counts/:id')
  stockCount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
  ) {
    return this.inventoryAuthority.stockCount(
      req.user.businessId,
      id,
      this.requiredOutletId(req),
    );
  }

  @Post('authority/stock-counts')
  @Permissions('inventory.count.manage')
  createStockCount(
    @Req() req: AuthRequest,
    @Body() dto: CreateStockCountDto,
  ) {
    return this.inventoryAuthority.createStockCount(
      req.user.businessId,
      {
        ...dto,
        outletId: this.requiredOutletId(req, dto.outletId),
      },
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Patch('authority/stock-counts/:countId/lines/:lineId')
  @Permissions('inventory.count.manage')
  updateStockCountLine(
    @Req() req: AuthRequest,
    @Param('countId') countId: string,
    @Param('lineId') lineId: string,
    @Body() dto: UpdateStockCountLineDto,
  ) {
    return this.inventoryAuthority.updateStockCountLine(
      req.user.businessId,
      countId,
      lineId,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('authority/stock-counts/:id/submit')
  @Permissions('inventory.count.manage')
  submitStockCount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: StockCountActionDto,
  ) {
    return this.inventoryAuthority.submitStockCount(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('authority/stock-counts/:id/approve')
  @Permissions('inventory.count.manage')
  approveStockCount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: StockCountActionDto,
  ) {
    return this.inventoryAuthority.approveStockCount(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('authority/stock-counts/:id/post')
  @Permissions('inventory.count.manage')
  postStockCount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: StockCountActionDto,
  ) {
    return this.inventoryAuthority.postStockCount(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Post('authority/stock-counts/:id/cancel')
  @Permissions('inventory.count.manage')
  cancelStockCount(
    @Req() req: AuthRequest,
    @Param('id') id: string,
    @Body() dto: StockCountActionDto,
  ) {
    return this.inventoryAuthority.cancelStockCount(
      req.user.businessId,
      id,
      dto,
      this.actor(req),
      this.requiredOutletId(req),
    );
  }

  @Get('authority/audit')
  @Permissions('inventory.audit.view')
  authorityAudit(
    @Req() req: AuthRequest,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('locationId') locationId?: string,
    @Query('outletId') outletId?: string,
  ) {
    return this.inventoryAuthority.auditEvents(req.user.businessId, {
      entityType: entityType || null,
      entityId: entityId || null,
      locationId: locationId || null,
      outletId: this.requiredOutletId(req, outletId),
    });
  }

}