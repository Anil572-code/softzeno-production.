import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateTableDto } from '../dto/create-table.dto';
import { UpdateTableDto } from '../dto/update-table.dto';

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
        name: dto.name,
        seats: dto.seats,
        capacity: dto.capacity ?? dto.seats,
        status: dto.status,
        shape: dto.shape,
      },
      select: {
        id: true,
        areaId: true,
        name: true,
        capacity: true,
        seats: true,
        status: true,
        shape: true,
        updatedAt: true,
      },
    });
  }
}