import { PrismaService } from '../../../database/prisma/prisma.service';
import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateMenuCategoryDto,  } from '../dto/create-menu-category.dto';
import { UpdateMenuCategoryDto } from '../dto/update-menu-category.dto';
import { CreateMenuItemDto } from '../dto/create-menu-item.dto';
import { UpdateMenuItemDto } from '../dto/update-menu-item.dto';

@Injectable()
export class MenuService {
  constructor(private readonly prisma: PrismaService) {}

  async ensureDefaultDepartments(businessId: string) {
    const kitchen = await this.prisma.productionDepartment.upsert({
      where: {
        businessId_name: {
          businessId,
          name: 'Kitchen',
        },
      },
      update: {
        ticketType: 'KOT',
        isActive: true,
        sortOrder: 0,
      },
      create: {
        businessId,
        name: 'Kitchen',
        ticketType: 'KOT',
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
        ticketType: 'BOT',
        isActive: true,
        sortOrder: 1,
      },
      create: {
        businessId,
        name: 'Bar',
        ticketType: 'BOT',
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
        isActive: true,
      },
      orderBy: {
        sortOrder: 'asc',
      },
    });
  }
  async createCategory(
  businessId: string,
  dto: CreateMenuCategoryDto,
) {
  const existing = await this.prisma.menuCategory.findFirst({
    where: {
      businessId,
      name: dto.name,
    },
  });

  if (existing) {
    throw new ConflictException('Menu category already exists');
  }

  return this.prisma.menuCategory.create({
    data: {
      businessId,
      name: dto.name,
      description: dto.description,
      sortOrder: dto.sortOrder ?? 0,
      isActive: true,
    },
  });
}

async findCategories(businessId: string) {
  return this.prisma.menuCategory.findMany({
    where: {
      businessId,
      isActive: true,
    },
    orderBy: [
      {
        sortOrder: 'asc',
      },
      {
        name: 'asc',
      },
    ],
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

  if (dto.name && dto.name !== category.name) {
    const duplicate = await this.prisma.menuCategory.findFirst({
      where: {
        businessId,
        name: dto.name,
      },
    });

    if (duplicate) {
      throw new ConflictException('Menu category already exists');
    }
  }

  return this.prisma.menuCategory.update({
    where: {
      id: categoryId,
    },
    data: dto,
  });
}
async createItem(
  businessId: string,
  dto: CreateMenuItemDto,
) {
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

  const department =
    await this.prisma.productionDepartment.findFirst({
      where: {
        id: dto.departmentId,
        businessId,
        isActive: true,
      },
    });

  if (!department) {
    throw new NotFoundException(
      'Production department not found',
    );
  }

  const existing = await this.prisma.menuItem.findFirst({
    where: {
      businessId,
      name: dto.name,
      isDeleted: false,
    },
  });

  if (existing) {
    throw new ConflictException('Menu item already exists');
  }

  return this.prisma.menuItem.create({
    data: {
      businessId,
      categoryId: dto.categoryId,
      departmentId: dto.departmentId,
      name: dto.name,
      description: dto.description,
      price: dto.price,
      costPrice: dto.costPrice,
      vatIncluded: dto.vatIncluded ?? true,
      showInPOS: dto.showInPOS ?? true,
      isAvailable: dto.isAvailable ?? true,
      stock: dto.stock,
      lowStockLimit: dto.lowStockLimit,
      imageUrl: dto.imageUrl,
      sortOrder: dto.sortOrder ?? 0,
    },
    include: {
      category: true,
      department: true,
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
      {
        sortOrder: 'asc',
      },
      {
        name: 'asc',
      },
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
      {
        sortOrder: 'asc',
      },
      {
        name: 'asc',
      },
    ],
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
    const department =
      await this.prisma.productionDepartment.findFirst({
        where: {
          id: dto.departmentId,
          businessId,
          isActive: true,
        },
      });

    if (!department) {
      throw new NotFoundException(
        'Production department not found',
      );
    }
  }

  if (dto.name && dto.name !== item.name) {
    const duplicate = await this.prisma.menuItem.findFirst({
      where: {
        businessId,
        name: dto.name,
        isDeleted: false,
      },
    });

    if (duplicate) {
      throw new ConflictException('Menu item already exists');
    }
  }

  return this.prisma.menuItem.update({
    where: {
      id: itemId,
    },
    data: dto,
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
}