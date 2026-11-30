import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  OperationalLocationStatus,
  OperationalLocationType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';

type OperationalLocationDb = Prisma.TransactionClient;

export type CreateOperationalLocationInput = {
  outletId?: string | null;
  parentId?: string | null;
  code: string;
  name: string;
  type: OperationalLocationType;
  description?: string | null;
  sortOrder?: number;
  createdById?: string | null;
};

export type UpdateOperationalLocationInput = {
  name?: string;
  description?: string | null;
  sortOrder?: number;
};

function clean(value: unknown, max: number) {
  return String(value ?? '').trim().slice(0, max);
}

@Injectable()
export class OperationalLocationAuthorityService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    businessId: string,
    options: {
      outletId?: string | null;
      includeInactive?: boolean;
    } = {},
  ) {
    const business = clean(businessId, 120);

    if (!business) {
      throw new BadRequestException('Business is required.');
    }

    return this.prisma.operationalLocation.findMany({
      where: {
        businessId: business,
        ...(options.outletId
          ? {
              OR: [
                { outletId: clean(options.outletId, 120) },
                { outletId: null },
              ],
            }
          : {}),
        ...(options.includeInactive
          ? {}
          : { status: OperationalLocationStatus.ACTIVE }),
      },
      orderBy: [
        { sortOrder: 'asc' },
        { name: 'asc' },
        { code: 'asc' },
      ],
    });
  }

  async get(businessId: string, id: string) {
    const location = await this.prisma.operationalLocation.findFirst({
      where: {
        id: clean(id, 120),
        businessId: clean(businessId, 120),
      },
    });

    if (!location) {
      throw new NotFoundException('Operational location not found.');
    }

    return location;
  }

  async create(
    businessId: string,
    input: CreateOperationalLocationInput,
  ) {
    const business = clean(businessId, 120);
    const code = clean(input.code, 64).toUpperCase();
    const name = clean(input.name, 160);
    const outletId = clean(input.outletId, 120) || null;
    const parentId = clean(input.parentId, 120) || null;

    if (!business) {
      throw new BadRequestException('Business is required.');
    }

    if (!code) {
      throw new BadRequestException(
        'Operational location code is required.',
      );
    }

    if (!name) {
      throw new BadRequestException(
        'Operational location name is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await this.assertBusiness(tx, business);
      await this.assertOutlet(tx, business, outletId);
      await this.assertParent(tx, business, outletId, parentId);

      const duplicate = await tx.operationalLocation.findUnique({
        where: {
          businessId_code: {
            businessId: business,
            code,
          },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ConflictException(
          `Operational location code ${code} already exists for this business.`,
        );
      }

      return tx.operationalLocation.create({
        data: {
          businessId: business,
          outletId,
          parentId,
          code,
          name,
          type: input.type,
          status: OperationalLocationStatus.ACTIVE,
          sortOrder: Number.isFinite(input.sortOrder)
            ? Math.trunc(Number(input.sortOrder))
            : 0,
          description: clean(input.description, 500) || null,
          createdById: clean(input.createdById, 120) || null,
        },
      });
    });
  }

  async update(
    businessId: string,
    id: string,
    input: UpdateOperationalLocationInput,
    expectedVersion?: number,
  ) {
    const business = clean(businessId, 120);
    const locationId = clean(id, 120);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.operationalLocation.findFirst({
        where: {
          id: locationId,
          businessId: business,
        },
      });

      if (!current) {
        throw new NotFoundException('Operational location not found.');
      }

      if (
        expectedVersion !== undefined &&
        current.version !== expectedVersion
      ) {
        throw new ConflictException(
          'Operational location changed since it was loaded.',
        );
      }

      const name =
        input.name === undefined
          ? current.name
          : clean(input.name, 160);

      if (!name) {
        throw new BadRequestException(
          'Operational location name cannot be empty.',
        );
      }

      const sortOrder =
        input.sortOrder === undefined
          ? current.sortOrder
          : Math.trunc(Number(input.sortOrder));

      if (!Number.isFinite(sortOrder)) {
        throw new BadRequestException(
          'Operational location sort order must be a finite integer.',
        );
      }

      return tx.operationalLocation.update({
        where: { id: current.id },
        data: {
          name,
          description:
            input.description === undefined
              ? current.description
              : clean(input.description, 500) || null,
          sortOrder,
          version: { increment: 1 },
        },
      });
    });
  }

  async setStatus(
    businessId: string,
    id: string,
    status: OperationalLocationStatus,
    expectedVersion?: number,
  ) {
    const business = clean(businessId, 120);
    const locationId = clean(id, 120);

    return this.prisma.$transaction(async (tx) => {
      const current = await tx.operationalLocation.findFirst({
        where: {
          id: locationId,
          businessId: business,
        },
      });

      if (!current) {
        throw new NotFoundException('Operational location not found.');
      }

      if (
        expectedVersion !== undefined &&
        current.version !== expectedVersion
      ) {
        throw new ConflictException(
          'Operational location changed since it was loaded.',
        );
      }

      if (
        status !== OperationalLocationStatus.ACTIVE &&
        current.status === OperationalLocationStatus.ACTIVE
      ) {
        const activeChildren = await tx.operationalLocation.count({
          where: {
            parentId: current.id,
            status: OperationalLocationStatus.ACTIVE,
          },
        });

        if (activeChildren > 0) {
          throw new ConflictException(
            'Deactivate or move active child locations before deactivating this location.',
          );
        }
      }

      return tx.operationalLocation.update({
        where: { id: current.id },
        data: {
          status,
          version: { increment: 1 },
        },
      });
    });
  }

  private async assertBusiness(
    tx: OperationalLocationDb,
    businessId: string,
  ) {
    const business = await tx.business.findUnique({
      where: { id: businessId },
      select: { id: true },
    });

    if (!business) {
      throw new NotFoundException('Business not found.');
    }
  }

  private async assertOutlet(
    tx: OperationalLocationDb,
    businessId: string,
    outletId: string | null,
  ) {
    if (!outletId) {
      return;
    }

    const outlet = await tx.outlet.findUnique({
      where: { id: outletId },
      select: {
        id: true,
        businessId: true,
      },
    });

    if (!outlet) {
      throw new NotFoundException('Outlet not found.');
    }

    if (outlet.businessId !== businessId) {
      throw new BadRequestException(
        'Operational location outlet must belong to the same business.',
      );
    }
  }

  private async assertParent(
    tx: OperationalLocationDb,
    businessId: string,
    outletId: string | null,
    parentId: string | null,
  ) {
    if (!parentId) {
      return;
    }

    const parent = await tx.operationalLocation.findUnique({
      where: { id: parentId },
      select: {
        id: true,
        businessId: true,
        outletId: true,
        status: true,
      },
    });

    if (!parent) {
      throw new NotFoundException(
        'Parent operational location not found.',
      );
    }

    if (parent.businessId !== businessId) {
      throw new BadRequestException(
        'Parent operational location must belong to the same business.',
      );
    }

    if (parent.status !== OperationalLocationStatus.ACTIVE) {
      throw new ConflictException(
        'Parent operational location must be active.',
      );
    }

    if (parent.outletId && parent.outletId !== outletId) {
      throw new BadRequestException(
        'An outlet-scoped parent can contain locations only for the same outlet.',
      );
    }
  }
}
