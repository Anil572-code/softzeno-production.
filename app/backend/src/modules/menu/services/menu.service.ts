import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ProductionTicketType, Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateMenuCategoryDto } from '../dto/create-menu-category.dto';
import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';
import { CreateMenuTypeDto } from '../dto/create-menu-type.dto';
import { UpdateMenuTypeDto } from '../dto/update-menu-type.dto';
import { CreateMenuItemDto } from '../dto/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/update-menu-item.dto';
type DepartmentPayload = {
  name?: string;
  ticketType?: ProductionTicketType | 'KOT' | 'BOT' | string;
  printerName?: string | null;
  isActive?: boolean;
  sortOrder?: number;
};
@Injectable()
export class MenuService {
  constructor(private readonly prisma: PrismaService) {}

  private async ensureDepartmentCanBeDeactivated(
    businessId: string,
    departmentId: string,
  ) {
    const activeItemCount = await this.prisma.menuItem.count({
      where: {
        businessId,
        departmentId,
        isDeleted: false,
      },
    });
    if (activeItemCount > 0) {
      throw new ConflictException(
        'This department has menu items. Move or trash those items before deactivating it.',
      );
    }
  }
  private async ensureCategoryCanBeDeactivated(
    businessId: string,
    categoryId: string,
  ) {
    const activeItemCount = await this.prisma.menuItem.count({
      where: {
        businessId,
        categoryId,
        isDeleted: false,
      },
    });
    if (activeItemCount > 0) {
      throw new ConflictException(
        'This category has menu items. Move or trash those items before deactivating it.',
      );
    }
    const activeTypeCount = await this.prisma.menuType.count({
      where: {
        businessId,
        categoryId,
        isActive: true,
      },
    });
    if (activeTypeCount > 0) {
      throw new ConflictException(
        'This category has active types. Deactivate those types first.',
      );
    }
  }
  private async ensureTypeCanBeDeactivated(
    businessId: string,
    typeId: string,
  ) {
    const activeItemCount = await this.prisma.menuItem.count({
      where: {
        businessId,
        typeId,
        isDeleted: false,
      },
    });
    if (activeItemCount > 0) {
      throw new ConflictException(
        'This type has menu items. Move or trash those items before deactivating it.',
      );
    }
  }
  private async ensureMenuItemParentsAreActive(
    businessId: string,
    departmentId: string,
    categoryId: string,
    typeId?: string | null,
  ) {
    const department = await this.prisma.productionDepartment.findFirst({
      where: {
        id: departmentId,
        businessId,
        isActive: true,
      },
    });
    if (!department) {
      throw new NotFoundException('Active production department not found');
    }
    const category = await this.prisma.menuCategory.findFirst({
      where: {
        id: categoryId,
        businessId,
        isActive: true,
      },
    });
    if (!category) {
      throw new NotFoundException('Active menu category not found');
    }
    if (typeId) {
      const type = await this.prisma.menuType.findFirst({
        where: {
          id: typeId,
          businessId,
          categoryId,
          isActive: true,
        },
      });
      if (!type) {
        throw new NotFoundException('Active menu type not found for selected category');
      }
    }
  }
  private cleanText(value: unknown) {
    return String(value ?? '').trim();
  }
  private toTicketType(value: unknown): ProductionTicketType {
    const clean = this.cleanText(value).toUpperCase();
    if (clean === 'BOT' || clean.includes('BAR')) {
      return ProductionTicketType.BOT;
    }
    return ProductionTicketType.KOT;
  }
  private async ensureUniqueDepartmentName(
    businessId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.productionDepartment.findFirst({
      where: {
        businessId,
        name,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) {
      throw new ConflictException('Production department already exists');
    }
  }
  private async ensureUniqueCategoryName(
    businessId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.menuCategory.findFirst({
      where: {
        businessId,
        name,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) {
      throw new ConflictException('Menu category already exists');
    }
  }
  private async ensureUniqueTypeName(
    businessId: string,
    categoryId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.menuType.findFirst({
      where: {
        businessId,
        categoryId,
        name,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) {
      throw new ConflictException('Menu type already exists in this category');
    }
  }
  private async ensureUniqueItemName(
    businessId: string,
    name: string,
    excludeId?: string,
  ) {
    const duplicate = await this.prisma.menuItem.findFirst({
      where: {
        businessId,
        name,
        isDeleted: false,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (duplicate) {
      throw new ConflictException('Menu item already exists');
    }
  }
  async ensureDefaultDepartments(businessId: string) {
    const kitchen = await this.prisma.productionDepartment.upsert({
      where: {
        businessId_name: {
          businessId,
          name: 'Kitchen',
        },
      },
      update: {
        ticketType: ProductionTicketType.KOT,
        isActive: true,
        sortOrder: 0,
      },
      create: {
        businessId,
        name: 'Kitchen',
        ticketType: ProductionTicketType.KOT,
        isActive: true,
        sortOrder: 0,
      },
    });
    const bar = await this.prisma.productionDepartment.upsert({
      where: {
        businessId_name: {
          businessId,
          name: 'Bar',
        },
      },
      update: {
        ticketType: ProductionTicketType.BOT,
        isActive: true,
        sortOrder: 1,
      },
      create: {
        businessId,
        name: 'Bar',
        ticketType: ProductionTicketType.BOT,
        isActive: true,
        sortOrder: 1,
      },
    });
    return {
      message: 'Default production departments are ready',
      departments: [kitchen, bar],
    };
  }
  async findDepartments(businessId: string) {
    return this.prisma.productionDepartment.findMany({
      where: {
        businessId,
      },
      orderBy: [
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });
  }
  async createDepartment(businessId: string, dto: DepartmentPayload) {
    const name = this.cleanText(dto.name);
    if (!name) {
      throw new BadRequestException('Department name is required');
    }
    await this.ensureUniqueDepartmentName(businessId, name);
    return this.prisma.productionDepartment.create({
      data: {
        businessId,
        name,
        ticketType: this.toTicketType(dto.ticketType || name),
        printerName: dto.printerName ? this.cleanText(dto.printerName) : null,
        isActive: dto.isActive ?? true,
        sortOrder: Number(dto.sortOrder ?? 0) || 0,
      },
    });
  }
  async updateDepartment(
    businessId: string,
    departmentId: string,
    dto: DepartmentPayload,
  ) {
    const department = await this.prisma.productionDepartment.findFirst({
      where: {
        id: departmentId,
        businessId,
      },
    });
    if (!department) {
      throw new NotFoundException('Production department not found');
    }
    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;
    if (nextName !== undefined && !nextName) {
      throw new BadRequestException('Department name is required');
    }
    if (nextName && nextName !== department.name) {
      await this.ensureUniqueDepartmentName(businessId, nextName, departmentId);
    }
    if (dto.isActive === false && department.isActive === true) {
      await this.ensureDepartmentCanBeDeactivated(businessId, departmentId);
    }
    return this.prisma.productionDepartment.update({
      where: {
        id: departmentId,
      },
      data: {
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(dto.ticketType !== undefined
          ? { ticketType: this.toTicketType(dto.ticketType) }
          : {}),
        ...(dto.printerName !== undefined
          ? { printerName: dto.printerName ? this.cleanText(dto.printerName) : null }
          : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.sortOrder !== undefined
          ? { sortOrder: Number(dto.sortOrder) || 0 }
          : {}),
      },
    });
  }
  async findCategories(businessId: string) {
    return this.prisma.menuCategory.findMany({
      where: {
        businessId,
      },
      orderBy: [
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });
  }
  async createCategory(
    businessId: string,
    dto: CreateMenuCategoryDto,
  ) {
    const name = this.cleanText(dto.name);
    if (!name) {
      throw new BadRequestException('Menu category name is required');
    }
    await this.ensureUniqueCategoryName(businessId, name);
    return this.prisma.menuCategory.create({
      data: {
        businessId,
        name,
        description: dto.description ? this.cleanText(dto.description) : null,
        sortOrder: dto.sortOrder ?? 0,
        isActive: true,
      },
    });
  }
  async updateCategory(
    businessId: string,
    categoryId: string,
    dto: UpdateMenuCategoryDto,
  ) {
    const category = await this.prisma.menuCategory.findFirst({
      where: {
        id: categoryId,
        businessId,
      },
    });
    if (!category) {
      throw new NotFoundException('Menu category not found');
    }
    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;
    if (nextName !== undefined && !nextName) {
      throw new BadRequestException('Menu category name is required');
    }
    if (nextName && nextName !== category.name) {
      await this.ensureUniqueCategoryName(businessId, nextName, categoryId);
    }
    if (dto.isActive === false && category.isActive === true) {
      await this.ensureCategoryCanBeDeactivated(businessId, categoryId);
    }
    return this.prisma.menuCategory.update({
      where: {
        id: categoryId,
      },
      data: {
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description ? this.cleanText(dto.description) : null }
          : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }
  async findTypes(businessId: string) {
    return this.prisma.menuType.findMany({
      where: {
        businessId,
      },
      include: {
        category: true,
      },
      orderBy: [
        {
          category: {
            sortOrder: 'asc',
          },
        },
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });
  }
  async createType(
    businessId: string,
    dto: CreateMenuTypeDto,
  ) {
    const name = this.cleanText(dto.name);
    if (!name) {
      throw new BadRequestException('Menu type name is required');
    }
    const category = await this.prisma.menuCategory.findFirst({
      where: {
        id: dto.categoryId,
        businessId,
        isActive: true,
      },
    });
    if (!category) {
      throw new NotFoundException('Menu category not found');
    }
    await this.ensureUniqueTypeName(businessId, dto.categoryId, name);
    return this.prisma.menuType.create({
      data: {
        businessId,
        categoryId: dto.categoryId,
        name,
        description: dto.description ? this.cleanText(dto.description) : null,
        sortOrder: dto.sortOrder ?? 0,
        isActive: dto.isActive ?? true,
      },
      include: {
        category: true,
      },
    });
  }
  async updateType(
    businessId: string,
    typeId: string,
    dto: UpdateMenuTypeDto,
  ) {
    const type = await this.prisma.menuType.findFirst({
      where: {
        id: typeId,
        businessId,
      },
    });
    if (!type) {
      throw new NotFoundException('Menu type not found');
    }
    let nextCategoryId = type.categoryId;
    if (dto.categoryId !== undefined) {
      const category = await this.prisma.menuCategory.findFirst({
        where: {
          id: dto.categoryId,
          businessId,
          isActive: true,
        },
      });
      if (!category) {
        throw new NotFoundException('Menu category not found');
      }
      nextCategoryId = dto.categoryId;
    }
    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;
    if (nextName !== undefined && !nextName) {
      throw new BadRequestException('Menu type name is required');
    }
    if (
      nextName &&
      (nextName !== type.name || nextCategoryId !== type.categoryId)
    ) {
      await this.ensureUniqueTypeName(businessId, nextCategoryId, nextName, typeId);
    }
    if (dto.isActive === false && type.isActive === true) {
      await this.ensureTypeCanBeDeactivated(businessId, typeId);
    }
    return this.prisma.menuType.update({
      where: {
        id: typeId,
      },
      data: {
        ...(dto.categoryId !== undefined ? { categoryId: nextCategoryId } : {}),
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description ? this.cleanText(dto.description) : null }
          : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: {
        category: true,
      },
    });
  }
  async findTrashedItems(businessId: string) {
    return this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: true,
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
      orderBy: [
        { updatedAt: 'desc' },
        { name: 'asc' },
      ],
    });
  }
  async findItems(businessId: string) {
    return this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: false,
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
      orderBy: [
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });
  }
  async findPOSItems(businessId: string) {
    return this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: false,
        showInPOS: true,
        isAvailable: true,
        category: {
          isActive: true,
        },
        department: {
          isActive: true,
        },
        OR: [
          { typeId: null },
          { type: { isActive: true } },
        ],
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
      orderBy: [
        {
          category: {
            sortOrder: 'asc',
          },
        },
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });
  }
  async createItem(
    businessId: string,
    dto: CreateMenuItemDto,
  ) {
    const name = this.cleanText(dto.name);
    if (!name) {
      throw new BadRequestException('Menu item name is required');
    }
    const category = await this.prisma.menuCategory.findFirst({
      where: {
        id: dto.categoryId,
        businessId,
        isActive: true,
      },
    });
    if (!category) {
      throw new NotFoundException('Menu category not found');
    }
    const department = await this.prisma.productionDepartment.findFirst({
      where: {
        id: dto.departmentId,
        businessId,
        isActive: true,
      },
    });
    if (!department) {
      throw new NotFoundException('Production department not found');
    }
    if (dto.typeId) {
      const type = await this.prisma.menuType.findFirst({
        where: {
          id: dto.typeId,
          businessId,
          categoryId: dto.categoryId,
          isActive: true,
        },
      });
      if (!type) {
        throw new NotFoundException('Menu type not found for selected category');
      }
    }
    await this.ensureMenuItemParentsAreActive(
      businessId,
      dto.departmentId,
      dto.categoryId,
      dto.typeId,
    );
    await this.ensureUniqueItemName(businessId, name);
    return this.prisma.menuItem.create({
      data: {
        businessId,
        categoryId: dto.categoryId,
        departmentId: dto.departmentId,
        typeId: dto.typeId ?? null,
        name,
        description: dto.description ? this.cleanText(dto.description) : null,
        price: new Prisma.Decimal(dto.price),
        costPrice:
          dto.costPrice === undefined || dto.costPrice === null
            ? null
            : new Prisma.Decimal(dto.costPrice),
        vatIncluded: dto.vatIncluded ?? true,
        showInPOS: dto.showInPOS ?? true,
        isAvailable: dto.isAvailable ?? true,
        stock: dto.stock ?? null,
        lowStockLimit: dto.lowStockLimit ?? null,
        imageUrl: dto.imageUrl ? this.cleanText(dto.imageUrl) : null,
        sortOrder: dto.sortOrder ?? 0,
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
    });
  }
  async updateItem(
    businessId: string,
    itemId: string,
    dto: UpdateMenuItemDto,
  ) {
    const item = await this.prisma.menuItem.findFirst({
      where: {
        id: itemId,
        businessId,
        isDeleted: false,
      },
    });
    if (!item) {
      throw new NotFoundException('Menu item not found');
    }
    if (dto.categoryId) {
      const category = await this.prisma.menuCategory.findFirst({
        where: {
          id: dto.categoryId,
          businessId,
          isActive: true,
        },
      });
      if (!category) {
        throw new NotFoundException('Menu category not found');
      }
    }
    if (dto.departmentId) {
      const department = await this.prisma.productionDepartment.findFirst({
        where: {
          id: dto.departmentId,
          businessId,
          isActive: true,
        },
      });
      if (!department) {
        throw new NotFoundException('Production department not found');
      }
    }
    if (dto.typeId !== undefined) {
      if (dto.typeId) {
        const categoryId = dto.categoryId ?? item.categoryId;
        const type = await this.prisma.menuType.findFirst({
          where: {
            id: dto.typeId,
            businessId,
            categoryId,
            isActive: true,
          },
        });
        if (!type) {
          throw new NotFoundException('Menu type not found for selected category');
        }
      }
    }
    if (
      dto.departmentId !== undefined ||
      dto.categoryId !== undefined ||
      dto.typeId !== undefined
    ) {
      await this.ensureMenuItemParentsAreActive(
        businessId,
        dto.departmentId ?? item.departmentId,
        dto.categoryId ?? item.categoryId,
        dto.typeId !== undefined ? dto.typeId : item.typeId,
      );
    }
    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;
    if (nextName !== undefined && !nextName) {
      throw new BadRequestException('Menu item name is required');
    }
    if (nextName && nextName !== item.name) {
      await this.ensureUniqueItemName(businessId, nextName, itemId);
    }
    return this.prisma.menuItem.update({
      where: {
        id: itemId,
      },
      data: {
        ...(dto.categoryId !== undefined ? { categoryId: dto.categoryId } : {}),
        ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),
        ...(dto.typeId !== undefined ? { typeId: dto.typeId || null } : {}),
        ...(nextName !== undefined ? { name: nextName } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description ? this.cleanText(dto.description) : null }
          : {}),
        ...(dto.price !== undefined ? { price: new Prisma.Decimal(dto.price) } : {}),
        ...(dto.costPrice !== undefined
          ? {
              costPrice:
                dto.costPrice === null
                  ? null
                  : new Prisma.Decimal(dto.costPrice),
            }
          : {}),
        ...(dto.vatIncluded !== undefined ? { vatIncluded: dto.vatIncluded } : {}),
        ...(dto.showInPOS !== undefined ? { showInPOS: dto.showInPOS } : {}),
        ...(dto.isAvailable !== undefined ? { isAvailable: dto.isAvailable } : {}),
        ...(dto.stock !== undefined ? { stock: dto.stock } : {}),
        ...(dto.lowStockLimit !== undefined ? { lowStockLimit: dto.lowStockLimit } : {}),
        ...(dto.imageUrl !== undefined
          ? { imageUrl: dto.imageUrl ? this.cleanText(dto.imageUrl) : null }
          : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
    });
  }
async softDeleteItem(businessId: string, itemId: string) {
    const item = await this.prisma.menuItem.findFirst({
      where: {
        id: itemId,
        businessId,
        isDeleted: false,
      },
    });
    if (!item) {
      throw new NotFoundException('Menu item not found');
    }
    return this.prisma.menuItem.update({
      where: {
        id: itemId,
      },
      data: {
        isDeleted: true,
        isAvailable: false,
        showInPOS: false,
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
    });
  }
async restoreItem(businessId: string, itemId: string) {
    const item = await this.prisma.menuItem.findFirst({
      where: {
        id: itemId,
        businessId,
        isDeleted: true,
      },
    });
    if (!item) {
      throw new NotFoundException('Trashed menu item not found');
    }
    await this.ensureMenuItemParentsAreActive(
      businessId,
      item.departmentId,
      item.categoryId,
      item.typeId,
    );
    return this.prisma.menuItem.update({
      where: {
        id: itemId,
      },
      data: {
        isDeleted: false,
        isAvailable: true,
        showInPOS: false,
      },
      include: {
        category: true,
        department: true,
        type: true,
      },
    });
  }

}
