import { Prisma } from '@prisma/client';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateFloorAreaDto } from '../dto/create-floor-area.dto';
import { UpdateFloorAreaDto } from '../dto/update-floor-area.dto';
import { SaveFloorLayoutDto } from '../dto/save-floor-layout.dto';

@Injectable()
export class FloorAreasService {
  constructor(private readonly prisma: PrismaService) {}

  async getLayout(businessId: string, areaId: string) {
    await this.assertAreaBelongsToBusiness(businessId, areaId);

    const layout = await this.prisma.floorLayout.findFirst({
      where: {
        businessId,
        areaId,
        isActive: true,
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });

    if (!layout) {
      throw new NotFoundException('Floor layout not found');
    }

    return layout;
  }

  async saveLayout(
    businessId: string,
    areaId: string,
    dto: SaveFloorLayoutDto,
  ) {
    await this.assertAreaBelongsToBusiness(businessId, areaId);

    const currentLayout = await this.prisma.floorLayout.findFirst({
      where: {
        businessId,
        areaId,
        isActive: true,
      },
      orderBy: {
        updatedAt: 'desc',
      },
    });

    const nextVersion = currentLayout ? currentLayout.version + 1 : 1;

    if (currentLayout) {
      await this.prisma.floorLayout.update({
        where: {
          id: currentLayout.id,
        },
        data: {
          isActive: false,
        },
      });
    }

    for (const table of (dto.tables ?? []) as any[]) {
      if (!table.id) continue;

      await this.prisma.restaurantTable.updateMany({
        where: {
          id: table.id,
          businessId,
          areaId,
        },
        data: {
          x: typeof table.x === 'number' ? table.x : undefined,
          y: typeof table.y === 'number' ? table.y : undefined,
          width: typeof table.width === 'number' ? table.width : undefined,
          height: typeof table.height === 'number' ? table.height : undefined,
          shape:
            table.shape === 'round' ||
            table.shape === 'square' ||
            table.shape === 'rectangle'
              ? table.shape
              : undefined,
          rotation:
            typeof table.rotation === 'number' ? table.rotation : undefined,
          opacity: typeof table.opacity === 'number' ? table.opacity : undefined,
        },
      });
    }

    return this.prisma.floorLayout.create({
      data: {
        businessId,
        areaId,
        canvasType: dto.canvasType,
        canvasWidth: dto.canvasWidth,
        canvasHeight: dto.canvasHeight,
        layoutJson: {
  tables: (dto.tables ?? []) as Prisma.InputJsonArray,
  blocks: (dto.blocks ?? []) as Prisma.InputJsonArray,
  lines: (dto.lines ?? []) as Prisma.InputJsonArray,
  texts: (dto.texts ?? []) as Prisma.InputJsonArray,
  zones: (dto.zones ?? []) as Prisma.InputJsonArray,
  layoutObjects: [],
  meta: (dto.meta ?? {}) as Prisma.InputJsonObject,
} satisfies Prisma.InputJsonObject,
        version: nextVersion,
        isActive: true,
      },
    });
  }

  async create(businessId: string, dto: CreateFloorAreaDto) {
    return this.prisma.floorArea.create({
      data: {
        businessId,
        name: dto.name,
        description: dto.description,
        sortOrder: dto.sortOrder ?? 0,
        layouts: {
          create: {
            businessId,
            canvasType: 'standard',
            canvasWidth: 1200,
            canvasHeight: 720,
            layoutJson: {
              tables: [],
              blocks: [],
              lines: [],
              texts: [],
              zones: [],
            },
            version: 1,
            isActive: true,
          },
        },
      },
      include: {
        layouts: true,
      },
    });
  }

  async findAll(businessId: string) {
    return this.prisma.floorArea.findMany({
      where: {
        businessId,
      },
      orderBy: [
        {
          sortOrder: 'asc',
        },
        {
          createdAt: 'asc',
        },
      ],
      include: {
        layouts: {
          where: {
            isActive: true,
          },
          orderBy: {
            updatedAt: 'desc',
          },
          take: 1,
        },
        tables: {
          select: {
            id: true,
            name: true,
            status: true,
            capacity: true,
            seats: true,
            x: true,
            y: true,
            width: true,
            height: true,
            shape: true,
            rotation: true,
            opacity: true,
          },
        },
      },
    });
  }

  async findOne(businessId: string, areaId: string) {
    const area = await this.prisma.floorArea.findFirst({
      where: {
        id: areaId,
        businessId,
      },
      include: {
        layouts: {
          where: {
            isActive: true,
          },
          orderBy: {
            updatedAt: 'desc',
          },
          take: 1,
        },
        tables: true,
      },
    });

    if (!area) {
      throw new NotFoundException('Floor area not found');
    }

    return area;
  }

  async update(
    businessId: string,
    areaId: string,
    dto: UpdateFloorAreaDto,
  ) {
    const area = await this.prisma.floorArea.findFirst({
      where: {
        id: areaId,
        businessId,
      },
    });

    if (!area) {
      throw new NotFoundException('Floor area not found');
    }

    return this.prisma.floorArea.update({
      where: {
        id: areaId,
      },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.description !== undefined
          ? { description: dto.description?.trim() || null }
          : {}),
        ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.canvasSize !== undefined ? { canvasSize: dto.canvasSize } : {}),
        ...(dto.canvasWidth !== undefined
          ? { canvasWidth: dto.canvasWidth }
          : {}),
        ...(dto.canvasHeight !== undefined
          ? { canvasHeight: dto.canvasHeight }
          : {}),
      },
    });
  }

  async assertAreaBelongsToBusiness(businessId: string, areaId: string) {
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

    return area;
  }
}