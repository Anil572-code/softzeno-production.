from pathlib import Path
import re
root = Path(r".")
schema_path = root / "app/backend/prisma/schema.prisma"
controller_path = root / "app/backend/src/modules/menu/controllers/menu.controller.ts"
service_path = root / "app/backend/src/modules/menu/services/menu.service.ts"
create_item_dto_path = root / "app/backend/src/modules/menu/dto/create-menu-item.dto.ts"
update_item_dto_path = root / "app/backend/src/modules/menu/dto/update-menu-item.dto.ts"
create_type_dto_path = root / "app/backend/src/modules/menu/dto/create-menu-type.dto.ts"
update_type_dto_path = root / "app/backend/src/modules/menu/dto/update-menu-type.dto.ts"
# -----------------------------
# 1. Prisma schema
# -----------------------------
schema = schema_path.read_text(encoding="utf-8")
if "menuTypes" not in schema[schema.find("model Business {"):schema.find("model User {")]:
    schema = schema.replace(
        "  menuItems                   MenuItem[]\n",
        "  menuItems                   MenuItem[]\n  menuTypes                   MenuType[]\n",
        1,
    )
if "menuTypes   MenuType[]" not in schema:
    schema = schema.replace(
        "  business    Business   @relation(fields: [businessId], references: [id])\n  menuItems   MenuItem[]\n",
        "  business    Business   @relation(fields: [businessId], references: [id])\n  menuTypes   MenuType[]\n  menuItems   MenuItem[]\n",
        1,
    )
if "model MenuType {" not in schema:
    menu_type_model = r'''
model MenuType {
  id          String       @id @default(cuid())
  businessId  String
  categoryId  String
  name        String
  description String?
  isActive    Boolean      @default(true)
  sortOrder   Int          @default(0)
  createdAt   DateTime     @default(now())
  updatedAt   DateTime     @updatedAt
  business    Business     @relation(fields: [businessId], references: [id])
  category    MenuCategory @relation(fields: [categoryId], references: [id])
  menuItems   MenuItem[]
  @@unique([businessId, categoryId, name])
  @@index([businessId])
  @@index([categoryId])
  @@index([isActive])
}
'''
    marker = "model Order {"
    if marker not in schema:
        raise SystemExit("Could not find model Order marker to insert MenuType.")
    schema = schema.replace(marker, menu_type_model + marker, 1)
if "  typeId            String?" not in schema:
    schema = schema.replace(
        "  sortOrder         Int                         @default(0)\n",
        "  sortOrder         Int                         @default(0)\n  typeId            String?\n",
        1,
    )
if "  type              MenuType?" not in schema:
    schema = schema.replace(
        "  department        ProductionDepartment        @relation(fields: [departmentId], references: [id])\n",
        "  department        ProductionDepartment        @relation(fields: [departmentId], references: [id])\n  type              MenuType?                   @relation(fields: [typeId], references: [id])\n",
        1,
    )
if "@@index([typeId])" not in schema[schema.find("model MenuItem {"):schema.find("model FloorArea {")]:
    schema = schema.replace(
        "  @@index([departmentId])\n}",
        "  @@index([departmentId])\n  @@index([typeId])\n}",
        1,
    )
schema_path.write_text(schema, encoding="utf-8")
# -----------------------------
# 2. DTO files
# -----------------------------
create_type_dto_path.write_text(r'''import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
export class CreateMenuTypeDto {
  @IsString()
  @IsNotEmpty()
  categoryId: string;
  @IsString()
  @IsNotEmpty()
  name: string;
  @IsOptional()
  @IsString()
  description?: string;
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
''', encoding="utf-8")
update_type_dto_path.write_text(r'''import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
export class UpdateMenuTypeDto {
  @IsOptional()
  @IsString()
  categoryId?: string;
  @IsOptional()
  @IsString()
  name?: string;
  @IsOptional()
  @IsString()
  description?: string;
  @IsOptional()
  @IsInt()
  @Min(0)
  sortOrder?: number;
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
''', encoding="utf-8")
create_item = create_item_dto_path.read_text(encoding="utf-8")
if "typeId?: string;" not in create_item:
    create_item = create_item.replace(
        '''  @IsString()
  @IsNotEmpty()
  departmentId: string;
''',
        '''  @IsString()
  @IsNotEmpty()
  departmentId: string;
  @IsOptional()
  @IsString()
  typeId?: string;
''',
        1,
    )
create_item_dto_path.write_text(create_item, encoding="utf-8")
update_item = update_item_dto_path.read_text(encoding="utf-8")
if "typeId?: string;" not in update_item:
    update_item = update_item.replace(
        '''  @IsOptional()
  @IsString()
  departmentId?: string;
''',
        '''  @IsOptional()
  @IsString()
  departmentId?: string;
  @IsOptional()
  @IsString()
  typeId?: string;
''',
        1,
    )
update_item_dto_path.write_text(update_item, encoding="utf-8")
# -----------------------------
# 3. Controller
# -----------------------------
controller = controller_path.read_text(encoding="utf-8")
if "CreateMenuTypeDto" not in controller:
    controller = controller.replace(
        "import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';\n",
        "import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';\nimport { CreateMenuTypeDto } from '../dto/create-menu-type.dto';\nimport { UpdateMenuTypeDto } from '../dto/update-menu-type.dto';\n",
        1,
    )
if "@Get('types')" not in controller:
    type_routes = r'''  @Get('types')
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
'''
    marker = "  @Get('items/trash')"
    if marker not in controller:
        raise SystemExit("Could not find controller marker before items trash.")
    controller = controller.replace(marker, type_routes + marker, 1)
controller_path.write_text(controller, encoding="utf-8")
# -----------------------------
# 4. Service
# -----------------------------
service = service_path.read_text(encoding="utf-8")
if "CreateMenuTypeDto" not in service:
    service = service.replace(
        "import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';\n",
        "import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';\nimport { CreateMenuTypeDto } from '../dto/create-menu-type.dto';\nimport { UpdateMenuTypeDto } from '../dto/update-menu-type.dto';\n",
        1,
    )
if "ensureUniqueTypeName" not in service:
    service = service.replace(
        '''  private async ensureUniqueItemName(
    businessId: string,
    name: string,
    excludeId?: string,
  ) {''',
        '''  private async ensureUniqueTypeName(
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
  ) {''',
        1,
    )
if "async findTypes(" not in service:
    type_methods = r'''  async findTypes(businessId: string) {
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
'''
    marker = "  async findTrashedItems(businessId: string) {"
    if marker not in service:
        raise SystemExit("Could not find service marker before findTrashedItems.")
    service = service.replace(marker, type_methods + marker, 1)
# include type in all MenuItem includes
service = service.replace(
    '''      include: {
        category: true,
        department: true,
      },''',
    '''      include: {
        category: true,
        department: true,
        type: true,
      },'''
)
# findPOSItems active type guard
if "type: {" not in service[service.find("async findPOSItems"):service.find("async createItem")]:
    service = service.replace(
        '''        department: {
          isActive: true,
        },
''',
        '''        department: {
          isActive: true,
        },
        OR: [
          { typeId: null },
          { type: { isActive: true } },
        ],
''',
        1,
    )
# createItem validation for typeId
if "if (dto.typeId) {" not in service[service.find("async createItem"):service.find("await this.ensureUniqueItemName", service.find("async createItem"))]:
    service = service.replace(
        '''    if (!department) {
      throw new NotFoundException('Production department not found');
    }
    await this.ensureUniqueItemName(businessId, name);''',
        '''    if (!department) {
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
    await this.ensureUniqueItemName(businessId, name);''',
        1,
    )
if "typeId: dto.typeId ?? null," not in service:
    service = service.replace(
        "        departmentId: dto.departmentId,\n",
        "        departmentId: dto.departmentId,\n        typeId: dto.typeId ?? null,\n",
        1,
    )
# updateItem validation for typeId
if "if (dto.typeId !== undefined) {" not in service:
    service = service.replace(
        '''    if (dto.departmentId) {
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
    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;''',
        '''    if (dto.departmentId) {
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
    const nextName = dto.name !== undefined ? this.cleanText(dto.name) : undefined;''',
        1,
    )
if "typeId: dto.typeId || null" not in service:
    service = service.replace(
        "        ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),\n",
        "        ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),\n        ...(dto.typeId !== undefined ? { typeId: dto.typeId || null } : {}),\n",
        1,
    )
service_path.write_text(service, encoding="utf-8")
print("Real MenuType backend patch applied.")
