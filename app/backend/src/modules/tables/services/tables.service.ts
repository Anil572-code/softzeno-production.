import {
  ForbiddenException,
  Injectable,
  ConflictException,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateTableDto } from '../dto/create-table.dto';
import { UpdateTableDto } from '../dto/update-table.dto';
import { CreateTableAreaDto } from "../dto/areas/create-table-area.dto";
import { UpdateTableAreaDto } from "../dto/areas/update-table-area.dto";

@Injectable()
export class TablesService {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    businessId: string,
    dto: CreateTableDto,
  ) {
    const area = await this.prisma.floorArea.findFirst({
      where: {
        id: dto.areaId,
        businessId,
      },
    });

    if (!area) {
      throw new ForbiddenException(
        'You do not have access to this floor area',
      );
    }

    return this.prisma.restaurantTable.create({
      data: {
        businessId,
        areaId: dto.areaId,
        name: dto.name,
        capacity: dto.seats,
        seats: dto.seats,
        status: 'Free',
        shape: dto.shape ?? 'round',
        rotation: dto.rotation ?? 0,
        opacity: dto.opacity ?? 100,
},
      select: {
        id: true,
        businessId: true,
        areaId: true,
        name: true,
        capacity: true,
        seats: true,
        status: true,
        shape: true,
        x: true,
        y: true,
        width: true,
        height: true,
        rotation: true,
        opacity: true,
createdAt: true,
      },
    });
  }

  async findAll(businessId: string) {
    return this.prisma.restaurantTable.findMany({
      where: {
        businessId,
      },
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        id: true,
        areaId: true,
        name: true,
        capacity: true,
        seats: true,
        status: true,
        shape: true,
        x: true,
        y: true,
        width: true,
        height: true,
        rotation: true,
        opacity: true,
createdAt: true,
        area: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });
  }

  async findByArea(
    businessId: string,
    areaId: string,
  ) {
    const area = await this.prisma.floorArea.findFirst({
      where: {
        id: areaId,
        businessId,
      },
    });

    if (!area) {
      throw new ForbiddenException(
        'You do not have access to this floor area',
      );
    }

    return this.prisma.restaurantTable.findMany({
      where: {
        businessId,
        areaId,
      },
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        id: true,
        areaId: true,
        name: true,
        capacity: true,
        seats: true,
        status: true,
        shape: true,
        x: true,
        y: true,
        width: true,
        height: true,
        rotation: true,
      opacity: true,
},
    });
  }

  async update(
    businessId: string,
    tableId: string,
    dto: UpdateTableDto,
  ) {
    const table = await this.prisma.restaurantTable.findFirst({
      where: {
        id: tableId,
        businessId,
      },
    });

    if (!table) {
      throw new NotFoundException('Table not found');
    }

    return this.prisma.restaurantTable.update({
      where: {
        id: tableId,
      },
      data: {
  ...(dto.name !== undefined ? { name: dto.name } : {}),
  ...(dto.seats !== undefined ? { seats: dto.seats, capacity: dto.seats } : {}),
  ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
  ...(dto.shape !== undefined ? { shape: dto.shape } : {}),
  ...(dto.x !== undefined ? { x: dto.x } : {}),
  ...(dto.y !== undefined ? { y: dto.y } : {}),
  ...(dto.width !== undefined ? { width: dto.width } : {}),
  ...(dto.height !== undefined ? { height: dto.height } : {}),
  ...(dto.rotation !== undefined ? { rotation: dto.rotation } : {}),
  ...(dto.opacity !== undefined ? { opacity: dto.opacity } : {}),
},
      select: {
        id: true,
        areaId: true,
        name: true,
        capacity: true,
        seats: true,
        status: true,
        shape: true,
        x: true,
        y: true,
        width: true,
        height: true,
        rotation: true,
        opacity: true,
updatedAt: true,
      },
    });
  }
  async remove(id: string, user: any) {
  const table = await this.prisma.restaurantTable.findFirst({
    where: {
      id,
      area: {
        businessId: user.businessId,
      },
    },
  });

  if (!table) {
    throw new NotFoundException("Table not found");
  }

  if (table.status === "Occupied") {
    throw new BadRequestException("Occupied table cannot be deleted");
  }

  await this.prisma.restaurantTable.delete({
    where: {
      id,
    },
  });

  return {
    success: true,
    message: "Table deleted successfully",
  };
}
async findAreas(user: any) {
  const areas = await this.prisma.floorArea.findMany({
    where: {
      businessId: user.businessId,
    },
    orderBy: {
      createdAt: 'asc',
    },
  });

  const areasWithCount = await Promise.all(
    areas.map(async (area) => {
      const tableCount = await this.prisma.restaurantTable.count({
        where: {
          businessId: user.businessId,
          areaId: area.id,
        },
      });

      return {
        ...area,
        _count: {
          tables: tableCount,
        },
      };
    }),
  );

  return areasWithCount;
}

async createArea(dto: CreateTableAreaDto, user: any) {
  const name = dto.name.trim();

  const existingArea = await this.prisma.floorArea.findFirst({
    where: {
      businessId: user.businessId,
      name: {
        equals: name,
        mode: 'insensitive',
      },
    },
  });

  if (existingArea) {
    throw new ConflictException('Area name already exists');
  }

  const area = await this.prisma.floorArea.create({
    data: {
      businessId: user.businessId,
      name,
    },
  });

  return {
    ...area,
    _count: {
      tables: 0,
    },
  };
}

async updateArea(id: string, dto: UpdateTableAreaDto, user: any) {
  const area = await this.prisma.floorArea.findFirst({
    where: {
      id,
      businessId: user.businessId,
    },
  });

  if (!area) {
    throw new NotFoundException('Area not found');
  }

  const data: {
    name?: string;
  } = {};

  if (dto.name !== undefined) {
    const name = dto.name.trim();

    const duplicateArea = await this.prisma.floorArea.findFirst({
      where: {
        businessId: user.businessId,
        id: {
          not: id,
        },
        name: {
          equals: name,
          mode: 'insensitive',
        },
      },
    });

    if (duplicateArea) {
      throw new ConflictException('Area name already exists');
    }

    data.name = name;
  }

  const updatedArea = await this.prisma.floorArea.update({
    where: {
      id,
    },
    data,
  });

  const tableCount = await this.prisma.restaurantTable.count({
    where: {
      businessId: user.businessId,
      areaId: id,
    },
  });

  return {
    ...updatedArea,
    _count: {
      tables: tableCount,
    },
  };
}

async deleteArea(id: string, user: any) {
  const area = await this.prisma.floorArea.findFirst({
    where: {
      id,
      businessId: user.businessId,
    },
  });

  if (!area) {
    throw new NotFoundException('Area not found');
  }

  const tableCount = await this.prisma.restaurantTable.count({
    where: {
      businessId: user.businessId,
      areaId: id,
    },
  });

  if (tableCount > 0) {
    throw new BadRequestException('Cannot delete area that has tables');
  }

  await this.prisma.floorArea.delete({
    where: {
      id,
    },
  });

  return {
    success: true,
    message: 'Area deleted successfully',
  };
}
}




