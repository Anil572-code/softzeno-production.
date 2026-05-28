const fs = require("fs");
const path = require("path");
const root = process.cwd();
const serviceFile = path.join(
  root,
  "app",
  "backend",
  "src",
  "modules",
  "menu",
  "services",
  "menu.service.ts"
);
const controllerFile = path.join(
  root,
  "app",
  "backend",
  "src",
  "modules",
  "menu",
  "controllers",
  "menu.controller.ts"
);
for (const file of [serviceFile, controllerFile]) {
  if (!fs.existsSync(file)) {
    throw new Error("Missing file: " + file);
  }
  fs.copyFileSync(
    file,
    `${file}.bak-menu-professional-${new Date().toISOString().replace(/[:.]/g, "-")}`
  );
}
const serviceContent = `import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ProductionTicketType, Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateMenuCategoryDto } from '../dto/create-menu-category.dto';
import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';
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
  async findItems(businessId: string) {
    return this.prisma.menuItem.findMany({
      where: {
        businessId,
        isDeleted: false,
      },
      include: {
        category: true,
        department: true,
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
      },
      include: {
        category: true,
        department: true,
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
    await this.ensureUniqueItemName(businessId, name);
    return this.prisma.menuItem.create({
      data: {
        businessId,
        categoryId: dto.categoryId,
        departmentId: dto.departmentId,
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
      },
    });
  }
  async softDeleteItem(
    businessId: string,
    itemId: string,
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
    return this.prisma.menuItem.update({
      where: {
        id: itemId,
      },
      data: {
        isDeleted: true,
        showInPOS: false,
        isAvailable: false,
      },
    });
  }
  async restoreItem(
    businessId: string,
    itemId: string,
  ) {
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
    return this.prisma.menuItem.update({
      where: {
        id: itemId,
      },
      data: {
        isDeleted: false,
        isAvailable: true,
      },
      include: {
        category: true,
        department: true,
      },
    });
  }
}
`;
const controllerContent = `import {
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
`;
fs.writeFileSync(serviceFile, serviceContent, "utf8");
fs.writeFileSync(controllerFile, controllerContent, "utf8");
console.log("Menu backend foundation patched safely.");
console.log("Backups created beside menu.service.ts and menu.controller.ts.");
