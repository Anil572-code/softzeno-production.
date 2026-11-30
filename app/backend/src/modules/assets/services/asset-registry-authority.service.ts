import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AssetAcquisitionIntakeStatus,
  AssetCondition,
  AssetCustodyAssignmentStatus,
  AssetCustodyPartyType,
  AssetEvidenceEntityType,
  AssetEvidenceStatus,
  AssetIncidentStatus,
  AssetOpeningBatchStatus,
  AssetOpeningFinancialLinkStatus,
  AssetOpeningLineStatus,
  AssetWarrantyStatus,
  AssetIncidentType,
  AssetTransferStatus,
  AssetVerificationResult,
  AssetVerificationSessionStatus,
  AssetLifecycleStatus,
  AssetOwnershipType,
  AssetSourceType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  AssetAvailableForUseDto,
  AssetLifecycleActionDto,
  AssetEvidenceActionDto,
  AssetIncidentActionDto,
  AssetOpeningBatchActionDto,
  AssetTransferActionDto,
  AssetVerificationActionDto,
  AssignAssetCustodyDto,
  AssetWarrantyActionDto,
  CancelAssetAcquisitionIntakeDto,
  CancelAssetDto,
  CreateAssetAcquisitionIntakeDto,
  CreateAssetCategoryDto,
  CreateAssetEvidenceDto,
  CreateAssetIncidentDto,
  CreateAssetOpeningBatchDto,
  CreateAssetWarrantyDto,
  CreateAssetDto,
  CreateAssetTransferDto,
  CreateAssetVerificationSessionDto,
  RecordAssetVerificationDto,
  RegisterAssetFromIntakeDto,
  ReleaseAssetCustodyDto,
  VerifyAssetOpeningLineDto,
  UpdateAssetCategoryDto,
  UpdateAssetDraftDto,
} from '../dto/assets.dto';

type AssetActor = {
  userId: string;
  email?: string | null;
  role?: string | null;
};

type Tx = Prisma.TransactionClient;

function clean(value: unknown, max = 500) {
  return String(value ?? '').trim().slice(0, max);
}

function optionalText(value: unknown, max: number) {
  const normalized = clean(value, max);
  return normalized || null;
}

function upper(value: unknown, max: number) {
  const normalized = clean(value, max);
  return normalized ? normalized.toUpperCase() : null;
}

@Injectable()
export class AssetRegistryAuthorityService {
  constructor(private readonly prisma: PrismaService) {}

  async overview(businessId: string, outletId?: string | null) {
    await this.assertEnabled(this.prisma, businessId, outletId || null);

    const where: Prisma.AssetWhereInput = {
      businessId,
      ...(outletId ? { outletId } : {}),
    };

    const [
      total,
      active,
      draft,
      availableForUse,
      inactive,
      cancelled,
      categories,
    ] = await Promise.all([
      this.prisma.asset.count({ where }),
      this.prisma.asset.count({
        where: { ...where, lifecycleStatus: AssetLifecycleStatus.ACTIVE },
      }),
      this.prisma.asset.count({
        where: { ...where, lifecycleStatus: AssetLifecycleStatus.DRAFT },
      }),
      this.prisma.asset.count({
        where: {
          ...where,
          lifecycleStatus: AssetLifecycleStatus.AVAILABLE_FOR_USE,
        },
      }),
      this.prisma.asset.count({
        where: { ...where, lifecycleStatus: AssetLifecycleStatus.INACTIVE },
      }),
      this.prisma.asset.count({
        where: { ...where, lifecycleStatus: AssetLifecycleStatus.CANCELLED },
      }),
      this.prisma.assetCategory.count({
        where: { businessId, isActive: true },
      }),
    ]);

    return {
      total,
      active,
      draft,
      availableForUse,
      inactive,
      cancelled,
      categories,
    };
  }

  async listCategories(businessId: string, includeInactive = false) {
    await this.assertEnabled(this.prisma, businessId, null);

    return this.prisma.assetCategory.findMany({
      where: {
        businessId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ name: 'asc' }, { code: 'asc' }],
    });
  }

  async createCategory(
    businessId: string,
    actor: AssetActor,
    dto: CreateAssetCategoryDto,
  ) {
    const code = upper(dto.code, 64);
    const name = clean(dto.name, 160);
    const parentCategoryId = optionalText(dto.parentCategoryId, 120);

    if (!code || !name) {
      throw new BadRequestException('Category code and name are required.');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.assertEnabled(tx, businessId, null);

      if (parentCategoryId) {
        await this.requireCategory(tx, businessId, parentCategoryId, true);
      }

      const duplicate = await tx.assetCategory.findUnique({
        where: {
          businessId_code: { businessId, code },
        },
        select: { id: true },
      });

      if (duplicate) {
        throw new ConflictException(
          `Asset category code ${code} already exists.`,
        );
      }

      const category = await tx.assetCategory.create({
        data: {
          businessId,
          parentCategoryId,
          code,
          name,
          description: optionalText(dto.description, 500),
          tagRequired: dto.tagRequired ?? false,
          serialNumberExpected: dto.serialNumberExpected ?? false,
          maintenanceEligible: dto.maintenanceEligible ?? false,
          verificationFrequencyDays:
            dto.verificationFrequencyDays ?? null,
          defaultOwnershipType: dto.defaultOwnershipType ?? null,
          createdById: actor.userId,
        },
      });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_CATEGORY',
        entityId: category.id,
        eventType: 'CATEGORY_CREATED',
        actor,
        afterSnapshot: category,
      });

      return category;
    });
  }

  async updateCategory(
    businessId: string,
    actor: AssetActor,
    id: string,
    dto: UpdateAssetCategoryDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertEnabled(tx, businessId, null);

      const current = await this.requireCategory(
        tx,
        businessId,
        id,
        false,
      );

      this.assertVersion(
        current.version,
        dto.expectedVersion,
        'Asset category',
      );

      const name =
        dto.name === undefined ? current.name : clean(dto.name, 160);

      if (!name) {
        throw new BadRequestException('Category name cannot be empty.');
      }

      const updated = await tx.assetCategory.update({
        where: { id: current.id },
        data: {
          name,
          description:
            dto.description === undefined
              ? current.description
              : optionalText(dto.description, 500),
          isActive:
            dto.isActive === undefined ? current.isActive : dto.isActive,
          tagRequired:
            dto.tagRequired === undefined
              ? current.tagRequired
              : dto.tagRequired,
          serialNumberExpected:
            dto.serialNumberExpected === undefined
              ? current.serialNumberExpected
              : dto.serialNumberExpected,
          maintenanceEligible:
            dto.maintenanceEligible === undefined
              ? current.maintenanceEligible
              : dto.maintenanceEligible,
          verificationFrequencyDays:
            dto.verificationFrequencyDays === undefined
              ? current.verificationFrequencyDays
              : dto.verificationFrequencyDays,
          defaultOwnershipType:
            dto.defaultOwnershipType === undefined
              ? current.defaultOwnershipType
              : dto.defaultOwnershipType,
          version: { increment: 1 },
        },
      });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_CATEGORY',
        entityId: current.id,
        eventType: 'CATEGORY_UPDATED',
        actor,
        beforeSnapshot: current,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  async listAssets(
    businessId: string,
    input: {
      outletId?: string | null;
      status?: string | null;
      categoryId?: string | null;
      search?: string | null;
    },
  ) {
    await this.assertEnabled(
      this.prisma,
      businessId,
      input.outletId || null,
    );

    const status = clean(input.status, 80);
    const search = clean(input.search, 180);

    const lifecycleStatus =
      status &&
      Object.values(AssetLifecycleStatus).includes(
        status as AssetLifecycleStatus,
      )
        ? (status as AssetLifecycleStatus)
        : undefined;

    return this.prisma.asset.findMany({
      where: {
        businessId,
        ...(input.outletId ? { outletId: input.outletId } : {}),
        ...(input.categoryId ? { categoryId: input.categoryId } : {}),
        ...(lifecycleStatus ? { lifecycleStatus } : {}),
        ...(search
          ? {
              OR: [
                { assetNumber: { contains: search, mode: 'insensitive' } },
                { assetTag: { contains: search, mode: 'insensitive' } },
                { name: { contains: search, mode: 'insensitive' } },
                { serialNumber: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        category: {
          select: { id: true, code: true, name: true },
        },
        currentLocation: {
          select: {
            id: true,
            code: true,
            name: true,
            type: true,
            outletId: true,
          },
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { assetNumber: 'asc' }],
      take: 250,
    });
  }

  async getAsset(businessId: string, id: string) {
    const asset = await this.prisma.asset.findFirst({
      where: { id, businessId },
      include: {
        category: true,
        currentLocation: true,
        auditEvents: {
          orderBy: { occurredAt: 'desc' },
          take: 100,
        },
      },
    });

    if (!asset) {
      throw new NotFoundException('Asset not found.');
    }

    await this.assertEnabled(
      this.prisma,
      businessId,
      asset.outletId || null,
    );

    return asset;
  }

  async createAsset(
    businessId: string,
    actor: AssetActor,
    dto: CreateAssetDto,
  ) {
    const assetNumber = upper(dto.assetNumber, 80);
    const assetTag = upper(dto.assetTag, 80);
    const name = clean(dto.name, 180);

    if (!assetNumber || !name) {
      throw new BadRequestException(
        'Asset number and asset name are required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await this.assertEnabled(tx, businessId, dto.outletId || null);

      const category = await this.requireCategory(
        tx,
        businessId,
        dto.categoryId,
        true,
      );

      await this.validatePlacement(tx, {
        businessId,
        outletId: dto.outletId || null,
        locationId: dto.currentLocationId || null,
      });

      if (dto.parentAssetId) {
        await this.requireAsset(tx, businessId, dto.parentAssetId);
      }

      if (category.tagRequired && !assetTag) {
        throw new BadRequestException(
          'An asset tag is required for this category.',
        );
      }

      const ownershipType =
        dto.ownershipType ||
        category.defaultOwnershipType ||
        AssetOwnershipType.OWNED;

      try {
        const asset = await tx.asset.create({
          data: {
            businessId,
            outletId: dto.outletId || null,
            categoryId: category.id,
            currentLocationId: dto.currentLocationId || null,
            parentAssetId: dto.parentAssetId || null,
            assetNumber,
            assetTag,
            name,
            description: optionalText(dto.description, 500),
            manufacturer: optionalText(dto.manufacturer, 160),
            model: optionalText(dto.model, 160),
            serialNumber: optionalText(dto.serialNumber, 160),
            ownershipType,
            lifecycleStatus: AssetLifecycleStatus.DRAFT,
            condition: dto.condition || AssetCondition.UNKNOWN,
            sourceType: dto.sourceType || AssetSourceType.MANUAL,
            notes: optionalText(dto.notes, 1000),
            createdById: actor.userId,
          },
        });

        await this.audit(tx, {
          businessId,
          assetId: asset.id,
          entityType: 'ASSET',
          entityId: asset.id,
          eventType: 'ASSET_CREATED',
          actor,
          afterSnapshot: asset,
        });

        return asset;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException(
            'Asset number or asset tag already exists for this business.',
          );
        }
        throw error;
      }
    });
  }

  async updateDraft(
    businessId: string,
    actor: AssetActor,
    id: string,
    dto: UpdateAssetDraftDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.requireAsset(tx, businessId, id);
      await this.assertEnabled(
        tx,
        businessId,
        current.outletId || dto.outletId || null,
      );

      if (current.lifecycleStatus !== AssetLifecycleStatus.DRAFT) {
        throw new ConflictException(
          'Only DRAFT assets can be edited directly.',
        );
      }

      this.assertVersion(
        current.version,
        dto.expectedVersion,
        'Asset',
      );

      const nextOutletId =
        dto.outletId === undefined
          ? current.outletId
          : dto.outletId || null;

      const nextLocationId =
        dto.currentLocationId === undefined
          ? current.currentLocationId
          : dto.currentLocationId || null;

      await this.validatePlacement(tx, {
        businessId,
        outletId: nextOutletId,
        locationId: nextLocationId,
      });

      const nextCategory =
        dto.categoryId === undefined
          ? await this.requireCategory(
              tx,
              businessId,
              current.categoryId,
              true,
            )
          : await this.requireCategory(
              tx,
              businessId,
              dto.categoryId,
              true,
            );

      const nextTag =
        dto.assetTag === undefined
          ? current.assetTag
          : upper(dto.assetTag, 80);

      if (nextCategory.tagRequired && !nextTag) {
        throw new BadRequestException(
          'An asset tag is required for this category.',
        );
      }

      if (dto.parentAssetId) {
        if (dto.parentAssetId === current.id) {
          throw new BadRequestException(
            'An asset cannot be its own parent.',
          );
        }
        await this.requireAsset(tx, businessId, dto.parentAssetId);
      }

      const nextName =
        dto.name === undefined ? current.name : clean(dto.name, 180);

      if (!nextName) {
        throw new BadRequestException('Asset name cannot be empty.');
      }

      try {
        const updated = await tx.asset.update({
          where: { id: current.id },
          data: {
            outletId: nextOutletId,
            categoryId: nextCategory.id,
            currentLocationId: nextLocationId,
            parentAssetId:
              dto.parentAssetId === undefined
                ? current.parentAssetId
                : dto.parentAssetId || null,
            assetTag: nextTag,
            name: nextName,
            description:
              dto.description === undefined
                ? current.description
                : optionalText(dto.description, 500),
            manufacturer:
              dto.manufacturer === undefined
                ? current.manufacturer
                : optionalText(dto.manufacturer, 160),
            model:
              dto.model === undefined
                ? current.model
                : optionalText(dto.model, 160),
            serialNumber:
              dto.serialNumber === undefined
                ? current.serialNumber
                : optionalText(dto.serialNumber, 160),
            ownershipType:
              dto.ownershipType || current.ownershipType,
            condition: dto.condition || current.condition,
            notes:
              dto.notes === undefined
                ? current.notes
                : optionalText(dto.notes, 1000),
            version: { increment: 1 },
          },
        });

        await this.audit(tx, {
          businessId,
          assetId: current.id,
          entityType: 'ASSET',
          entityId: current.id,
          eventType: 'ASSET_DRAFT_UPDATED',
          actor,
          beforeSnapshot: current,
          afterSnapshot: updated,
        });

        return updated;
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException(
            'Asset tag already exists for this business.',
          );
        }
        throw error;
      }
    });
  }

  async markAvailableForUse(
    businessId: string,
    actor: AssetActor,
    id: string,
    dto: AssetAvailableForUseDto,
  ) {
    return this.transition(
      businessId,
      actor,
      id,
      [
        AssetLifecycleStatus.DRAFT,
        AssetLifecycleStatus.RECEIVED,
        AssetLifecycleStatus.PENDING_INSTALLATION,
        AssetLifecycleStatus.PENDING_COMMISSIONING,
      ],
      AssetLifecycleStatus.AVAILABLE_FOR_USE,
      'ASSET_MARKED_AVAILABLE_FOR_USE',
      dto.expectedVersion,
      dto.reason,
      {
        availableForUseDate: new Date(dto.availableForUseDate),
      },
    );
  }

  async activate(
    businessId: string,
    actor: AssetActor,
    id: string,
    dto: AssetLifecycleActionDto,
  ) {
    return this.transition(
      businessId,
      actor,
      id,
      [AssetLifecycleStatus.AVAILABLE_FOR_USE],
      AssetLifecycleStatus.ACTIVE,
      'ASSET_ACTIVATED',
      dto.expectedVersion,
      dto.reason,
      { activatedAt: new Date(), inactiveAt: null },
    );
  }

  async deactivate(
    businessId: string,
    actor: AssetActor,
    id: string,
    dto: AssetLifecycleActionDto,
  ) {
    return this.transition(
      businessId,
      actor,
      id,
      [AssetLifecycleStatus.ACTIVE],
      AssetLifecycleStatus.INACTIVE,
      'ASSET_DEACTIVATED',
      dto.expectedVersion,
      dto.reason,
      { inactiveAt: new Date() },
    );
  }

  async reactivate(
    businessId: string,
    actor: AssetActor,
    id: string,
    dto: AssetLifecycleActionDto,
  ) {
    return this.transition(
      businessId,
      actor,
      id,
      [AssetLifecycleStatus.INACTIVE],
      AssetLifecycleStatus.ACTIVE,
      'ASSET_REACTIVATED',
      dto.expectedVersion,
      dto.reason,
      { inactiveAt: null },
    );
  }

  async cancel(
    businessId: string,
    actor: AssetActor,
    id: string,
    dto: CancelAssetDto,
  ) {
    return this.transition(
      businessId,
      actor,
      id,
      [
        AssetLifecycleStatus.DRAFT,
        AssetLifecycleStatus.RECEIVED,
        AssetLifecycleStatus.PENDING_INSTALLATION,
        AssetLifecycleStatus.PENDING_COMMISSIONING,
        AssetLifecycleStatus.AVAILABLE_FOR_USE,
      ],
      AssetLifecycleStatus.CANCELLED,
      'ASSET_CANCELLED',
      dto.expectedVersion,
      dto.reason,
      {
        cancelledAt: new Date(),
        cancelledById: actor.userId,
        cancellationReason: clean(dto.reason, 500),
      },
    );
  }


  async listAcquisitionIntakes(
    businessId: string,
    outletId?: string | null,
  ) {
    await this.assertEnabled(
      this.prisma,
      businessId,
      outletId || null,
    );

    return this.prisma.assetAcquisitionIntake.findMany({
      where: {
        businessId,
        ...(outletId ? { outletId } : {}),
      },
      include: {
        category: {
          select: {
            id: true,
            code: true,
            name: true,
            tagRequired: true,
          },
        },
        currentLocation: {
          select: {
            id: true,
            code: true,
            name: true,
            type: true,
            outletId: true,
          },
        },
        _count: {
          select: {
            assets: true,
          },
        },
      },
      orderBy: [
        { createdAt: 'desc' },
        { itemName: 'asc' },
      ],
      take: 250,
    });
  }

  async createAcquisitionIntake(
    businessId: string,
    actor: AssetActor,
    dto: CreateAssetAcquisitionIntakeDto,
  ) {
    const itemName = clean(dto.itemName, 180);

    if (!itemName) {
      throw new BadRequestException(
        'Acquisition intake item name is required.',
      );
    }

    if (
      !Number.isInteger(dto.quantityExpected) ||
      dto.quantityExpected < 1 ||
      dto.quantityExpected > 1000
    ) {
      throw new BadRequestException(
        'Acquisition intake quantity must be between 1 and 1000.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await this.assertEnabled(
        tx,
        businessId,
        dto.outletId || null,
      );

      const category = await this.requireCategory(
        tx,
        businessId,
        dto.categoryId,
        true,
      );

      await this.validatePlacement(tx, {
        businessId,
        outletId: dto.outletId || null,
        locationId: dto.currentLocationId || null,
      });

      const intake = await tx.assetAcquisitionIntake.create({
        data: {
          businessId,
          outletId: dto.outletId || null,
          categoryId: category.id,
          currentLocationId: dto.currentLocationId || null,
          sourceType: AssetSourceType.MANUAL,
          sourceModule: 'ASSETS',
          itemName,
          description: optionalText(dto.description, 500),
          quantityExpected: dto.quantityExpected,
          quantityRegistered: 0,
          ownershipType:
            dto.ownershipType ||
            category.defaultOwnershipType ||
            AssetOwnershipType.OWNED,
          manufacturer: optionalText(dto.manufacturer, 160),
          model: optionalText(dto.model, 160),
          status: AssetAcquisitionIntakeStatus.PENDING,
          notes: optionalText(dto.notes, 1000),
          createdById: actor.userId,
        },
      });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_ACQUISITION_INTAKE',
        entityId: intake.id,
        eventType: 'INTAKE_CREATED',
        actor,
        afterSnapshot: intake,
      });

      return intake;
    });
  }

  async registerAssetFromIntake(
    businessId: string,
    actor: AssetActor,
    intakeId: string,
    dto: RegisterAssetFromIntakeDto,
  ) {
    const assetNumber = upper(dto.assetNumber, 80);
    const assetTag = upper(dto.assetTag, 80);

    if (!assetNumber) {
      throw new BadRequestException(
        'Asset number is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const intake =
        await tx.assetAcquisitionIntake.findFirst({
          where: {
            id: intakeId,
            businessId,
          },
        });

      if (!intake) {
        throw new NotFoundException(
          'Asset acquisition intake not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        intake.outletId || null,
      );

      if (
        intake.status !==
          AssetAcquisitionIntakeStatus.PENDING &&
        intake.status !==
          AssetAcquisitionIntakeStatus.PARTIALLY_REGISTERED
      ) {
        throw new ConflictException(
          `Intake cannot register Assets while ${intake.status}.`,
        );
      }

      this.assertVersion(
        intake.version,
        dto.expectedVersion,
        'Asset acquisition intake',
      );

      if (
        intake.quantityRegistered >=
        intake.quantityExpected
      ) {
        throw new ConflictException(
          'All expected Assets have already been registered.',
        );
      }

      const category = await this.requireCategory(
        tx,
        businessId,
        intake.categoryId,
        true,
      );

      await this.validatePlacement(tx, {
        businessId,
        outletId: intake.outletId,
        locationId: intake.currentLocationId,
      });

      if (category.tagRequired && !assetTag) {
        throw new BadRequestException(
          'An asset tag is required for this category.',
        );
      }

      const assetName =
        clean(dto.name, 180) || intake.itemName;

      const nextUnit = intake.quantityRegistered + 1;
      const sourceEntityType =
        intake.sourceEntityType ||
        'ASSET_ACQUISITION_INTAKE';
      const sourceEntityId =
        intake.sourceEntityId || intake.id;
      const sourceKey = [
        intake.sourceModule,
        sourceEntityType,
        sourceEntityId,
        intake.sourceLineId || 'ROOT',
        `UNIT:${nextUnit}`,
      ].join(':');

      try {
        const asset = await tx.asset.create({
          data: {
            businessId,
            outletId: intake.outletId,
            categoryId: intake.categoryId,
            currentLocationId:
              intake.currentLocationId,
            acquisitionIntakeId: intake.id,
            assetNumber,
            assetTag,
            name: assetName,
            manufacturer: intake.manufacturer,
            model: intake.model,
            serialNumber:
              optionalText(dto.serialNumber, 160),
            ownershipType: intake.ownershipType,
            lifecycleStatus:
              AssetLifecycleStatus.DRAFT,
            condition:
              dto.condition ||
              AssetCondition.UNKNOWN,
            sourceType: intake.sourceType,
            notes:
              optionalText(dto.notes, 1000) ||
              intake.notes,
            createdById: actor.userId,
          },
        });

        await tx.assetSourceLink.create({
          data: {
            businessId,
            assetId: asset.id,
            acquisitionIntakeId: intake.id,
            sourceModule: intake.sourceModule,
            sourceEntityType,
            sourceEntityId,
            sourceLineId: intake.sourceLineId,
            sourceKey,
            sourceReference:
              intake.sourceReference,
          },
        });

        const nextStatus =
          nextUnit === intake.quantityExpected
            ? AssetAcquisitionIntakeStatus.COMPLETED
            : AssetAcquisitionIntakeStatus.PARTIALLY_REGISTERED;

        const updatedIntake =
          await tx.assetAcquisitionIntake.update({
            where: {
              id: intake.id,
            },
            data: {
              quantityRegistered: nextUnit,
              status: nextStatus,
              version: {
                increment: 1,
              },
            },
          });

        await this.audit(tx, {
          businessId,
          assetId: asset.id,
          entityType: 'ASSET',
          entityId: asset.id,
          eventType:
            'ASSET_CREATED_FROM_ACQUISITION_INTAKE',
          actor,
          afterSnapshot: asset,
        });

        await this.audit(tx, {
          businessId,
          entityType: 'ASSET_ACQUISITION_INTAKE',
          entityId: intake.id,
          eventType: 'INTAKE_UNIT_REGISTERED',
          actor,
          beforeSnapshot: intake,
          afterSnapshot: updatedIntake,
        });

        return {
          asset,
          intake: updatedIntake,
        };
      } catch (error) {
        if (
          error instanceof
            Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException(
            'Asset number, asset tag, or source link already exists.',
          );
        }

        throw error;
      }
    });
  }

  async cancelAcquisitionIntake(
    businessId: string,
    actor: AssetActor,
    intakeId: string,
    dto: CancelAssetAcquisitionIntakeDto,
  ) {
    const reason = clean(dto.reason, 500);

    if (!reason) {
      throw new BadRequestException(
        'Cancellation reason is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const intake =
        await tx.assetAcquisitionIntake.findFirst({
          where: {
            id: intakeId,
            businessId,
          },
        });

      if (!intake) {
        throw new NotFoundException(
          'Asset acquisition intake not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        intake.outletId || null,
      );

      this.assertVersion(
        intake.version,
        dto.expectedVersion,
        'Asset acquisition intake',
      );

      if (
        intake.status !==
          AssetAcquisitionIntakeStatus.PENDING ||
        intake.quantityRegistered !== 0
      ) {
        throw new ConflictException(
          'Only an untouched PENDING intake can be cancelled. Registered Assets are never deleted by intake cancellation.',
        );
      }

      const cancelled =
        await tx.assetAcquisitionIntake.update({
          where: {
            id: intake.id,
          },
          data: {
            status:
              AssetAcquisitionIntakeStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelledById: actor.userId,
            cancellationReason: reason,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_ACQUISITION_INTAKE',
        entityId: intake.id,
        eventType: 'INTAKE_CANCELLED',
        actor,
        reason,
        beforeSnapshot: intake,
        afterSnapshot: cancelled,
      });

      return cancelled;
    });
  }


  async custodyHistory(
    businessId: string,
    assetId: string,
  ) {
    const asset = await this.requireAsset(
      this.prisma,
      businessId,
      assetId,
    );

    await this.assertEnabled(
      this.prisma,
      businessId,
      asset.outletId || null,
    );

    return this.prisma.assetCustodyAssignment.findMany({
      where: {
        businessId,
        assetId,
      },
      orderBy: [
        { assignedAt: 'desc' },
        { createdAt: 'desc' },
      ],
      take: 200,
    });
  }

  async assignCustody(
    businessId: string,
    actor: AssetActor,
    assetId: string,
    dto: AssignAssetCustodyDto,
  ) {
    const custodianName = clean(
      dto.custodianName,
      180,
    );

    if (!custodianName) {
      throw new BadRequestException(
        'Custodian name is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const asset = await this.requireAsset(
        tx,
        businessId,
        assetId,
      );

      await this.assertEnabled(
        tx,
        businessId,
        asset.outletId || null,
      );

      this.assertAssetCustodyEligible(asset.lifecycleStatus);

      this.assertVersion(
        asset.version,
        dto.expectedAssetVersion,
        'Asset',
      );

      await this.assertNoOpenTransfer(
        tx,
        businessId,
        asset.id,
      );

      const active =
        await tx.assetCustodyAssignment.findFirst({
          where: {
            businessId,
            assetId: asset.id,
            activeSlot: 'ACTIVE',
            status: AssetCustodyAssignmentStatus.ACTIVE,
          },
        });

      if (active) {
        await tx.assetCustodyAssignment.update({
          where: {
            id: active.id,
          },
          data: {
            status:
              AssetCustodyAssignmentStatus.ENDED,
            activeSlot: null,
            endedAt: new Date(),
            endedById: actor.userId,
            endedReason:
              optionalText(dto.reason, 500) ||
              'Superseded by a new custody assignment.',
            version: {
              increment: 1,
            },
          },
        });
      }

      const assignment =
        await tx.assetCustodyAssignment.create({
          data: {
            businessId,
            assetId: asset.id,
            custodianType: dto.custodianType,
            custodianRefId:
              optionalText(dto.custodianRefId, 160),
            custodianName,
            status:
              AssetCustodyAssignmentStatus.ACTIVE,
            activeSlot: 'ACTIVE',
            assignedAt: new Date(),
            assignedById: actor.userId,
          },
        });

      const updatedAsset = await tx.asset.update({
        where: {
          id: asset.id,
        },
        data: {
          version: {
            increment: 1,
          },
        },
      });

      await this.audit(tx, {
        businessId,
        assetId: asset.id,
        entityType: 'ASSET_CUSTODY_ASSIGNMENT',
        entityId: assignment.id,
        eventType: 'ASSET_CUSTODY_ASSIGNED',
        actor,
        reason: optionalText(dto.reason, 500),
        beforeSnapshot: active || undefined,
        afterSnapshot: assignment,
      });

      return {
        assignment,
        asset: updatedAsset,
      };
    });
  }

  async releaseCustody(
    businessId: string,
    actor: AssetActor,
    assetId: string,
    dto: ReleaseAssetCustodyDto,
  ) {
    const reason = clean(
      dto.reason,
      500,
    );

    if (!reason) {
      throw new BadRequestException(
        'Custody release reason is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const asset = await this.requireAsset(
        tx,
        businessId,
        assetId,
      );

      await this.assertEnabled(
        tx,
        businessId,
        asset.outletId || null,
      );

      this.assertAssetCustodyEligible(asset.lifecycleStatus);

      this.assertVersion(
        asset.version,
        dto.expectedAssetVersion,
        'Asset',
      );

      await this.assertNoOpenTransfer(
        tx,
        businessId,
        asset.id,
      );

      const active =
        await tx.assetCustodyAssignment.findFirst({
          where: {
            businessId,
            assetId: asset.id,
            activeSlot: 'ACTIVE',
            status: AssetCustodyAssignmentStatus.ACTIVE,
          },
        });

      if (!active) {
        throw new ConflictException(
          'Asset has no active custody assignment.',
        );
      }

      const ended =
        await tx.assetCustodyAssignment.update({
          where: {
            id: active.id,
          },
          data: {
            status:
              AssetCustodyAssignmentStatus.ENDED,
            activeSlot: null,
            endedAt: new Date(),
            endedById: actor.userId,
            endedReason: reason,
            version: {
              increment: 1,
            },
          },
        });

      const updatedAsset = await tx.asset.update({
        where: {
          id: asset.id,
        },
        data: {
          version: {
            increment: 1,
          },
        },
      });

      await this.audit(tx, {
        businessId,
        assetId: asset.id,
        entityType: 'ASSET_CUSTODY_ASSIGNMENT',
        entityId: active.id,
        eventType: 'ASSET_CUSTODY_RELEASED',
        actor,
        reason,
        beforeSnapshot: active,
        afterSnapshot: ended,
      });

      return {
        assignment: ended,
        asset: updatedAsset,
      };
    });
  }

  async listTransfers(
    businessId: string,
    input: {
      assetId?: string | null;
      status?: string | null;
      outletId?: string | null;
    } = {},
  ) {
    await this.assertEnabled(
      this.prisma,
      businessId,
      input.outletId || null,
    );

    const status = clean(
      input.status,
      80,
    );

    const transferStatus =
      status &&
      Object.values(AssetTransferStatus).includes(
        status as AssetTransferStatus,
      )
        ? (status as AssetTransferStatus)
        : undefined;

    return this.prisma.assetTransfer.findMany({
      where: {
        businessId,
        ...(input.assetId
          ? { assetId: input.assetId }
          : {}),
        ...(transferStatus
          ? { status: transferStatus }
          : {}),
        ...(input.outletId
          ? {
              OR: [
                { fromOutletId: input.outletId },
                { toOutletId: input.outletId },
              ],
            }
          : {}),
      },
      include: {
        asset: {
          select: {
            id: true,
            assetNumber: true,
            assetTag: true,
            name: true,
            lifecycleStatus: true,
          },
        },
        fromLocation: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
        toLocation: {
          select: {
            id: true,
            code: true,
            name: true,
          },
        },
      },
      orderBy: [
        { createdAt: 'desc' },
        { transferNumber: 'desc' },
      ],
      take: 300,
    });
  }

  async getTransfer(
    businessId: string,
    transferId: string,
  ) {
    const transfer =
      await this.prisma.assetTransfer.findFirst({
        where: {
          id: transferId,
          businessId,
        },
        include: {
          asset: true,
          fromLocation: true,
          toLocation: true,
          custodyAssignments: {
            orderBy: {
              createdAt: 'desc',
            },
          },
        },
      });

    if (!transfer) {
      throw new NotFoundException(
        'Asset transfer not found.',
      );
    }

    await this.assertEnabled(
      this.prisma,
      businessId,
      transfer.fromOutletId ||
        transfer.toOutletId ||
        null,
    );

    return transfer;
  }

  async createTransfer(
    businessId: string,
    actor: AssetActor,
    assetId: string,
    dto: CreateAssetTransferDto,
  ) {
    const reason = clean(
      dto.reason,
      500,
    );

    if (!reason) {
      throw new BadRequestException(
        'Transfer reason is required.',
      );
    }

    const toCustodianName = optionalText(
      dto.toCustodianName,
      180,
    );

    if (
      (
        dto.toCustodianType ||
        dto.toCustodianRefId
      ) &&
      !toCustodianName
    ) {
      throw new BadRequestException(
        'Destination custodian name is required when custody is changing.',
      );
    }

    if (
      toCustodianName &&
      !dto.toCustodianType
    ) {
      throw new BadRequestException(
        'Destination custodian type is required when custody is changing.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const asset = await this.requireAsset(
        tx,
        businessId,
        assetId,
      );

      await this.assertEnabled(
        tx,
        businessId,
        asset.outletId || dto.toOutletId || null,
      );

      this.assertAssetCustodyEligible(asset.lifecycleStatus);

      this.assertVersion(
        asset.version,
        dto.expectedAssetVersion,
        'Asset',
      );

      const nextOutletId =
        dto.toOutletId === undefined
          ? asset.outletId
          : dto.toOutletId || null;

      const nextLocationId =
        dto.toLocationId === undefined
          ? asset.currentLocationId
          : dto.toLocationId || null;

      await this.validatePlacement(tx, {
        businessId,
        outletId: nextOutletId,
        locationId: nextLocationId,
      });

      if (
        nextOutletId === asset.outletId &&
        nextLocationId === asset.currentLocationId &&
        !toCustodianName
      ) {
        throw new BadRequestException(
          'Transfer must change location, outlet, or custody.',
        );
      }

      const transferNumber =
        `ATR-${new Date()
          .toISOString()
          .slice(0, 10)
          .replace(/-/g, '')}-${randomUUID()
          .slice(0, 8)
          .toUpperCase()}`;

      try {
        const transfer =
          await tx.assetTransfer.create({
            data: {
              businessId,
              assetId: asset.id,
              transferNumber,
              fromOutletId: asset.outletId,
              toOutletId: nextOutletId,
              fromLocationId:
                asset.currentLocationId,
              toLocationId:
                nextLocationId,
              toCustodianType:
                dto.toCustodianType || null,
              toCustodianRefId:
                optionalText(
                  dto.toCustodianRefId,
                  160,
                ),
              toCustodianName,
              reason,
              notes:
                optionalText(dto.notes, 1000),
              status:
                AssetTransferStatus.DRAFT,
              openSlot: 'OPEN',
              createdById: actor.userId,
            },
          });

        await this.audit(tx, {
          businessId,
          assetId: asset.id,
          entityType: 'ASSET_TRANSFER',
          entityId: transfer.id,
          eventType: 'ASSET_TRANSFER_CREATED',
          actor,
          reason,
          afterSnapshot: transfer,
        });

        return transfer;
      } catch (error) {
        if (
          error instanceof
            Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw new ConflictException(
            'Asset already has an open transfer.',
          );
        }

        throw error;
      }
    });
  }

  async submitTransfer(
    businessId: string,
    actor: AssetActor,
    transferId: string,
    dto: AssetTransferActionDto,
  ) {
    return this.transitionTransfer(
      businessId,
      actor,
      transferId,
      AssetTransferStatus.DRAFT,
      AssetTransferStatus.SUBMITTED,
      'ASSET_TRANSFER_SUBMITTED',
      dto.expectedTransferVersion,
      dto.reason,
      {
        submittedAt: new Date(),
        submittedById: actor.userId,
      },
    );
  }

  async approveTransfer(
    businessId: string,
    actor: AssetActor,
    transferId: string,
    dto: AssetTransferActionDto,
  ) {
    return this.transitionTransfer(
      businessId,
      actor,
      transferId,
      AssetTransferStatus.SUBMITTED,
      AssetTransferStatus.APPROVED,
      'ASSET_TRANSFER_APPROVED',
      dto.expectedTransferVersion,
      dto.reason,
      {
        approvedAt: new Date(),
        approvedById: actor.userId,
      },
    );
  }

  async dispatchTransfer(
    businessId: string,
    actor: AssetActor,
    transferId: string,
    dto: AssetTransferActionDto,
  ) {
    return this.transitionTransfer(
      businessId,
      actor,
      transferId,
      AssetTransferStatus.APPROVED,
      AssetTransferStatus.IN_TRANSIT,
      'ASSET_TRANSFER_DISPATCHED',
      dto.expectedTransferVersion,
      dto.reason,
      {
        dispatchedAt: new Date(),
        dispatchedById: actor.userId,
      },
    );
  }

  async receiveTransfer(
    businessId: string,
    actor: AssetActor,
    transferId: string,
    dto: AssetTransferActionDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const transfer =
        await tx.assetTransfer.findFirst({
          where: {
            id: transferId,
            businessId,
          },
        });

      if (!transfer) {
        throw new NotFoundException(
          'Asset transfer not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        transfer.toOutletId ||
          transfer.fromOutletId ||
          null,
      );

      if (
        transfer.status !==
        AssetTransferStatus.IN_TRANSIT
      ) {
        throw new ConflictException(
          'Only an IN_TRANSIT Asset transfer can be received.',
        );
      }

      this.assertVersion(
        transfer.version,
        dto.expectedTransferVersion,
        'Asset transfer',
      );

      const asset = await this.requireAsset(
        tx,
        businessId,
        transfer.assetId,
      );

      this.assertAssetCustodyEligible(asset.lifecycleStatus);

      if (
        asset.outletId !== transfer.fromOutletId ||
        asset.currentLocationId !==
          transfer.fromLocationId
      ) {
        throw new ConflictException(
          'Asset location changed after transfer creation. Resolve the conflicting movement before receiving.',
        );
      }

      await this.validatePlacement(tx, {
        businessId,
        outletId: transfer.toOutletId,
        locationId: transfer.toLocationId,
      });

      const beforeAsset = asset;

      const updatedAsset =
        await tx.asset.update({
          where: {
            id: asset.id,
          },
          data: {
            outletId: transfer.toOutletId,
            currentLocationId:
              transfer.toLocationId,
            version: {
              increment: 1,
            },
          },
        });

      let newCustody = null;

      if (transfer.toCustodianName) {
        const active =
          await tx.assetCustodyAssignment.findFirst({
            where: {
              businessId,
              assetId: asset.id,
              activeSlot: 'ACTIVE',
              status:
                AssetCustodyAssignmentStatus.ACTIVE,
            },
          });

        if (active) {
          await tx.assetCustodyAssignment.update({
            where: {
              id: active.id,
            },
            data: {
              status:
                AssetCustodyAssignmentStatus.ENDED,
              activeSlot: null,
              endedAt: new Date(),
              endedById: actor.userId,
              endedReason:
                `Transferred via ${transfer.transferNumber}`,
              version: {
                increment: 1,
              },
            },
          });
        }

        newCustody =
          await tx.assetCustodyAssignment.create({
            data: {
              businessId,
              assetId: asset.id,
              custodianType:
                transfer.toCustodianType ||
                AssetCustodyPartyType.OTHER,
              custodianRefId:
                transfer.toCustodianRefId,
              custodianName:
                transfer.toCustodianName,
              status:
                AssetCustodyAssignmentStatus.ACTIVE,
              activeSlot: 'ACTIVE',
              assignedAt: new Date(),
              assignedById: actor.userId,
              sourceTransferId:
                transfer.id,
            },
          });
      }

      const received =
        await tx.assetTransfer.update({
          where: {
            id: transfer.id,
          },
          data: {
            status:
              AssetTransferStatus.RECEIVED,
            openSlot: null,
            receivedAt: new Date(),
            receivedById: actor.userId,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: asset.id,
        entityType: 'ASSET_TRANSFER',
        entityId: transfer.id,
        eventType: 'ASSET_TRANSFER_RECEIVED',
        actor,
        reason: optionalText(dto.reason, 500),
        beforeSnapshot: {
          transfer,
          asset: beforeAsset,
        },
        afterSnapshot: {
          transfer: received,
          asset: updatedAsset,
          custody: newCustody,
        },
      });

      return {
        transfer: received,
        asset: updatedAsset,
        custodyAssignment: newCustody,
      };
    });
  }

  async cancelTransfer(
    businessId: string,
    actor: AssetActor,
    transferId: string,
    dto: AssetTransferActionDto,
  ) {
    const reason = clean(
      dto.reason,
      500,
    );

    if (!reason) {
      throw new BadRequestException(
        'Transfer cancellation reason is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const transfer =
        await tx.assetTransfer.findFirst({
          where: {
            id: transferId,
            businessId,
          },
        });

      if (!transfer) {
        throw new NotFoundException(
          'Asset transfer not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        transfer.fromOutletId ||
          transfer.toOutletId ||
          null,
      );

      this.assertVersion(
        transfer.version,
        dto.expectedTransferVersion,
        'Asset transfer',
      );

      if (
        transfer.status ===
          AssetTransferStatus.RECEIVED ||
        transfer.status ===
          AssetTransferStatus.CANCELLED
      ) {
        throw new ConflictException(
          'Received or already-cancelled transfers cannot be cancelled. Use a controlled new transfer/correction after receipt.',
        );
      }

      const cancelled =
        await tx.assetTransfer.update({
          where: {
            id: transfer.id,
          },
          data: {
            status:
              AssetTransferStatus.CANCELLED,
            openSlot: null,
            cancelledAt: new Date(),
            cancelledById: actor.userId,
            cancellationReason: reason,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: transfer.assetId,
        entityType: 'ASSET_TRANSFER',
        entityId: transfer.id,
        eventType: 'ASSET_TRANSFER_CANCELLED',
        actor,
        reason,
        beforeSnapshot: transfer,
        afterSnapshot: cancelled,
      });

      return cancelled;
    });
  }


  async listVerificationSessions(
    businessId: string,
    outletId?: string | null,
  ) {
    await this.assertEnabled(
      this.prisma,
      businessId,
      outletId || null,
    );

    return this.prisma.assetVerificationSession.findMany({
      where: {
        businessId,
        ...(outletId ? { outletId } : {}),
      },
      include: {
        _count: {
          select: { lines: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  async createVerificationSession(
    businessId: string,
    actor: AssetActor,
    dto: CreateAssetVerificationSessionDto,
  ) {
    const assetIds = [...new Set(dto.assetIds.map((id) => clean(id, 120)))].filter(Boolean);

    if (assetIds.length < 1) {
      throw new BadRequestException(
        'At least one Asset is required for verification.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      await this.assertEnabled(
        tx,
        businessId,
        dto.outletId || null,
      );

      if (dto.locationId) {
        await this.validatePlacement(tx, {
          businessId,
          outletId: dto.outletId || null,
          locationId: dto.locationId,
        });
      }

      const assets = await tx.asset.findMany({
        where: {
          businessId,
          id: { in: assetIds },
          lifecycleStatus: {
            notIn: [
              AssetLifecycleStatus.CANCELLED,
              AssetLifecycleStatus.DISPOSED,
            ],
          },
        },
      });

      if (assets.length !== assetIds.length) {
        throw new BadRequestException(
          'One or more Assets are missing, cancelled, disposed, or outside this business.',
        );
      }

      const sessionNumber =
        `AVS-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 8).toUpperCase()}`;

      const session = await tx.assetVerificationSession.create({
        data: {
          businessId,
          sessionNumber,
          outletId: optionalText(dto.outletId, 120),
          locationId: optionalText(dto.locationId, 120),
          scopeNote: optionalText(dto.scopeNote, 1000),
          status: AssetVerificationSessionStatus.DRAFT,
          createdById: actor.userId,
        },
      });

      for (const asset of assets) {
        const custody =
          await tx.assetCustodyAssignment.findFirst({
            where: {
              businessId,
              assetId: asset.id,
              activeSlot: 'ACTIVE',
              status: AssetCustodyAssignmentStatus.ACTIVE,
            },
            select: {
              custodianName: true,
            },
          });

        await tx.assetVerificationLine.create({
          data: {
            sessionId: session.id,
            assetId: asset.id,
            expectedOutletId: asset.outletId,
            expectedLocationId: asset.currentLocationId,
            expectedCondition: asset.condition,
            expectedCustodianName:
              custody?.custodianName || null,
            result: AssetVerificationResult.UNCHECKED,
          },
        });
      }

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_VERIFICATION_SESSION',
        entityId: session.id,
        eventType: 'ASSET_VERIFICATION_SESSION_CREATED',
        actor,
        afterSnapshot: {
          session,
          assetCount: assets.length,
        },
      });

      return session;
    });
  }

  async startVerificationSession(
    businessId: string,
    actor: AssetActor,
    sessionId: string,
    dto: AssetVerificationActionDto,
  ) {
    return this.transitionVerificationSession(
      businessId,
      actor,
      sessionId,
      AssetVerificationSessionStatus.DRAFT,
      AssetVerificationSessionStatus.IN_PROGRESS,
      dto.expectedSessionVersion,
      'ASSET_VERIFICATION_STARTED',
      {
        startedAt: new Date(),
        startedById: actor.userId,
      },
      dto.reason,
    );
  }

  async recordVerification(
    businessId: string,
    actor: AssetActor,
    sessionId: string,
    assetId: string,
    dto: RecordAssetVerificationDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const session =
        await tx.assetVerificationSession.findFirst({
          where: { id: sessionId, businessId },
        });

      if (!session) {
        throw new NotFoundException(
          'Asset verification session not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        session.outletId || null,
      );

      if (
        session.status !==
        AssetVerificationSessionStatus.IN_PROGRESS
      ) {
        throw new ConflictException(
          'Verification observations can only be recorded while session is IN_PROGRESS.',
        );
      }

      const line =
        await tx.assetVerificationLine.findFirst({
          where: {
            sessionId,
            assetId,
          },
        });

      if (!line) {
        throw new NotFoundException(
          'Asset is not part of this verification session.',
        );
      }

      this.assertVersion(
        line.version,
        dto.expectedLineVersion,
        'Asset verification line',
      );

      let result: AssetVerificationResult =
        AssetVerificationResult.NOT_FOUND;

      if (dto.found) {
        const hasVariance =
          (dto.observedOutletId !== undefined &&
            (dto.observedOutletId || null) !==
              line.expectedOutletId) ||
          (dto.observedLocationId !== undefined &&
            (dto.observedLocationId || null) !==
              line.expectedLocationId) ||
          (dto.observedCondition !== undefined &&
            dto.observedCondition !==
              line.expectedCondition) ||
          (dto.observedCustodianName !== undefined &&
            (clean(dto.observedCustodianName, 180) || null) !==
              line.expectedCustodianName);

        result = hasVariance
          ? AssetVerificationResult.VARIANCE
          : AssetVerificationResult.MATCHED;
      }

      const updated =
        await tx.assetVerificationLine.update({
          where: { id: line.id },
          data: {
            result,
            observedOutletId:
              optionalText(dto.observedOutletId, 120),
            observedLocationId:
              optionalText(dto.observedLocationId, 120),
            observedCondition:
              dto.observedCondition || null,
            observedCustodianName:
              optionalText(dto.observedCustodianName, 180),
            discrepancyNote:
              optionalText(dto.discrepancyNote, 1000),
            verifiedAt: new Date(),
            verifiedById: actor.userId,
            version: { increment: 1 },
          },
        });

      await this.audit(tx, {
        businessId,
        assetId,
        entityType: 'ASSET_VERIFICATION_LINE',
        entityId: line.id,
        eventType:
          result === AssetVerificationResult.MATCHED
            ? 'ASSET_VERIFICATION_MATCHED'
            : 'ASSET_VERIFICATION_DISCREPANCY_RECORDED',
        actor,
        beforeSnapshot: line,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  async submitVerificationSession(
    businessId: string,
    actor: AssetActor,
    sessionId: string,
    dto: AssetVerificationActionDto,
  ) {
    const unchecked =
      await this.prisma.assetVerificationLine.count({
        where: {
          sessionId,
          result: AssetVerificationResult.UNCHECKED,
        },
      });

    if (unchecked > 0) {
      throw new ConflictException(
        `Verification session still has ${unchecked} unchecked Asset(s).`,
      );
    }

    return this.transitionVerificationSession(
      businessId,
      actor,
      sessionId,
      AssetVerificationSessionStatus.IN_PROGRESS,
      AssetVerificationSessionStatus.SUBMITTED,
      dto.expectedSessionVersion,
      'ASSET_VERIFICATION_SUBMITTED',
      {
        submittedAt: new Date(),
        submittedById: actor.userId,
      },
      dto.reason,
    );
  }

  async completeVerificationSession(
    businessId: string,
    actor: AssetActor,
    sessionId: string,
    dto: AssetVerificationActionDto,
  ) {
    return this.transitionVerificationSession(
      businessId,
      actor,
      sessionId,
      AssetVerificationSessionStatus.SUBMITTED,
      AssetVerificationSessionStatus.COMPLETED,
      dto.expectedSessionVersion,
      'ASSET_VERIFICATION_COMPLETED',
      {
        completedAt: new Date(),
        completedById: actor.userId,
      },
      dto.reason,
    );
  }

  async cancelVerificationSession(
    businessId: string,
    actor: AssetActor,
    sessionId: string,
    dto: AssetVerificationActionDto,
  ) {
    const reason = clean(dto.reason, 500);

    if (!reason) {
      throw new BadRequestException(
        'Verification cancellation reason is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const session =
        await tx.assetVerificationSession.findFirst({
          where: { id: sessionId, businessId },
        });

      if (!session) {
        throw new NotFoundException(
          'Asset verification session not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        session.outletId || null,
      );

      this.assertVersion(
        session.version,
        dto.expectedSessionVersion,
        'Asset verification session',
      );

      if (
        session.status ===
          AssetVerificationSessionStatus.COMPLETED ||
        session.status ===
          AssetVerificationSessionStatus.CANCELLED
      ) {
        throw new ConflictException(
          'Completed or already-cancelled verification cannot be cancelled.',
        );
      }

      const cancelled =
        await tx.assetVerificationSession.update({
          where: { id: session.id },
          data: {
            status: AssetVerificationSessionStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelledById: actor.userId,
            cancellationReason: reason,
            version: { increment: 1 },
          },
        });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_VERIFICATION_SESSION',
        entityId: session.id,
        eventType: 'ASSET_VERIFICATION_CANCELLED',
        actor,
        reason,
        beforeSnapshot: session,
        afterSnapshot: cancelled,
      });

      return cancelled;
    });
  }

  async listIncidents(
    businessId: string,
    assetId?: string | null,
  ) {
    await this.assertEnabled(
      this.prisma,
      businessId,
      null,
    );

    return this.prisma.assetIncident.findMany({
      where: {
        businessId,
        ...(assetId ? { assetId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
  }

  async createIncident(
    businessId: string,
    actor: AssetActor,
    dto: CreateAssetIncidentDto,
  ) {
    const description = clean(dto.description, 2000);

    if (!description) {
      throw new BadRequestException(
        'Incident description is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const asset = await this.requireAsset(
        tx,
        businessId,
        dto.assetId,
      );

      await this.assertEnabled(
        tx,
        businessId,
        asset.outletId || null,
      );

      if (dto.verificationLineId) {
        const line =
          await tx.assetVerificationLine.findFirst({
            where: {
              id: dto.verificationLineId,
              assetId: asset.id,
              session: { businessId },
            },
          });

        if (!line) {
          throw new BadRequestException(
            'Verification line does not belong to this Asset/business.',
          );
        }
      }

      const occurredAt = dto.occurredAt
        ? new Date(dto.occurredAt)
        : null;

      if (
        occurredAt &&
        Number.isNaN(occurredAt.getTime())
      ) {
        throw new BadRequestException(
          'Incident occurredAt is invalid.',
        );
      }

      const incident =
        await tx.assetIncident.create({
          data: {
            businessId,
            assetId: asset.id,
            incidentNumber:
              `AIN-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${randomUUID().slice(0, 8).toUpperCase()}`,
            verificationLineId:
              optionalText(dto.verificationLineId, 120),
            type: dto.type,
            status: AssetIncidentStatus.OPEN,
            occurredAt,
            description,
            reportedById: actor.userId,
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: asset.id,
        entityType: 'ASSET_INCIDENT',
        entityId: incident.id,
        eventType: 'ASSET_INCIDENT_REPORTED',
        actor,
        afterSnapshot: incident,
      });

      return incident;
    });
  }

  async reviewIncident(
    businessId: string,
    actor: AssetActor,
    incidentId: string,
    dto: AssetIncidentActionDto,
  ) {
    return this.transitionIncident(
      businessId,
      actor,
      incidentId,
      AssetIncidentStatus.OPEN,
      AssetIncidentStatus.UNDER_REVIEW,
      dto.expectedIncidentVersion,
      'ASSET_INCIDENT_REVIEW_STARTED',
      {
        reviewNote: optionalText(dto.note, 2000),
        reviewedAt: new Date(),
        reviewedById: actor.userId,
      },
    );
  }

  async resolveIncident(
    businessId: string,
    actor: AssetActor,
    incidentId: string,
    dto: AssetIncidentActionDto,
  ) {
    const note = clean(dto.note, 2000);

    if (!note) {
      throw new BadRequestException(
        'Incident resolution note is required.',
      );
    }

    return this.transitionIncident(
      businessId,
      actor,
      incidentId,
      AssetIncidentStatus.UNDER_REVIEW,
      AssetIncidentStatus.RESOLVED,
      dto.expectedIncidentVersion,
      'ASSET_INCIDENT_RESOLVED',
      {
        resolutionNote: note,
        resolvedAt: new Date(),
        resolvedById: actor.userId,
      },
    );
  }

  async cancelIncident(
    businessId: string,
    actor: AssetActor,
    incidentId: string,
    dto: AssetIncidentActionDto,
  ) {
    const reason = clean(dto.note, 2000);

    if (!reason) {
      throw new BadRequestException(
        'Incident cancellation reason is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const incident =
        await tx.assetIncident.findFirst({
          where: { id: incidentId, businessId },
        });

      if (!incident) {
        throw new NotFoundException(
          'Asset incident not found.',
        );
      }

      const asset = await this.requireAsset(
        tx,
        businessId,
        incident.assetId,
      );

      await this.assertEnabled(
        tx,
        businessId,
        asset.outletId || null,
      );

      this.assertVersion(
        incident.version,
        dto.expectedIncidentVersion,
        'Asset incident',
      );

      if (
        incident.status === AssetIncidentStatus.RESOLVED ||
        incident.status === AssetIncidentStatus.CANCELLED
      ) {
        throw new ConflictException(
          'Resolved or already-cancelled incident cannot be cancelled.',
        );
      }

      const cancelled =
        await tx.assetIncident.update({
          where: { id: incident.id },
          data: {
            status: AssetIncidentStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelledById: actor.userId,
            cancellationReason: reason,
            version: { increment: 1 },
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: incident.assetId,
        entityType: 'ASSET_INCIDENT',
        entityId: incident.id,
        eventType: 'ASSET_INCIDENT_CANCELLED',
        actor,
        reason,
        beforeSnapshot: incident,
        afterSnapshot: cancelled,
      });

      return cancelled;
    });
  }


  async listWarranties(
    businessId: string,
    assetId: string,
  ) {
    const asset = await this.requireAsset(
      this.prisma,
      businessId,
      assetId,
    );

    await this.assertEnabled(
      this.prisma,
      businessId,
      asset.outletId || null,
    );

    const now = new Date();

    const rows = await this.prisma.assetWarranty.findMany({
      where: {
        businessId,
        assetId,
      },
      orderBy: [
        { coverageEndDate: 'desc' },
        { createdAt: 'desc' },
      ],
      take: 100,
    });

    return rows.map((row) => ({
      ...row,
      isExpired:
        row.coverageEndDate != null &&
        row.coverageEndDate.getTime() < now.getTime(),
    }));
  }

  async registerWarranty(
    businessId: string,
    actor: AssetActor,
    assetId: string,
    dto: CreateAssetWarrantyDto,
  ) {
    const providerName = clean(
      dto.providerName,
      180,
    );

    if (!providerName) {
      throw new BadRequestException(
        'Warranty provider name is required.',
      );
    }

    const start = new Date(
      dto.coverageStartDate,
    );

    const end = dto.coverageEndDate
      ? new Date(dto.coverageEndDate)
      : null;

    if (Number.isNaN(start.getTime())) {
      throw new BadRequestException(
        'Warranty coverageStartDate is invalid.',
      );
    }

    if (
      end &&
      (
        Number.isNaN(end.getTime()) ||
        end.getTime() < start.getTime()
      )
    ) {
      throw new BadRequestException(
        'Warranty coverageEndDate must be on or after coverageStartDate.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const asset = await this.requireAsset(
        tx,
        businessId,
        assetId,
      );

      await this.assertEnabled(
        tx,
        businessId,
        asset.outletId || null,
      );

      if (
        asset.lifecycleStatus ===
          AssetLifecycleStatus.CANCELLED
      ) {
        throw new ConflictException(
          'Cancelled Asset cannot receive a warranty record.',
        );
      }

      const warranty =
        await tx.assetWarranty.create({
          data: {
            businessId,
            assetId: asset.id,
            providerName,
            warrantyNumber:
              optionalText(dto.warrantyNumber, 120),
            coverageStartDate: start,
            coverageEndDate: end,
            contactName:
              optionalText(dto.contactName, 180),
            contactPhone:
              optionalText(dto.contactPhone, 80),
            contactEmail:
              optionalText(dto.contactEmail, 180),
            termsSummary:
              optionalText(dto.termsSummary, 2000),
            status:
              AssetWarrantyStatus.REGISTERED,
            registeredById: actor.userId,
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: asset.id,
        entityType: 'ASSET_WARRANTY',
        entityId: warranty.id,
        eventType: 'ASSET_WARRANTY_REGISTERED',
        actor,
        afterSnapshot: warranty,
      });

      return warranty;
    });
  }

  async voidWarranty(
    businessId: string,
    actor: AssetActor,
    warrantyId: string,
    dto: AssetWarrantyActionDto,
  ) {
    const reason = clean(dto.reason, 1000);

    if (!reason) {
      throw new BadRequestException(
        'Warranty void reason is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const warranty =
        await tx.assetWarranty.findFirst({
          where: {
            id: warrantyId,
            businessId,
          },
        });

      if (!warranty) {
        throw new NotFoundException(
          'Asset warranty not found.',
        );
      }

      const asset = await this.requireAsset(
        tx,
        businessId,
        warranty.assetId,
      );

      await this.assertEnabled(
        tx,
        businessId,
        asset.outletId || null,
      );

      this.assertVersion(
        warranty.version,
        dto.expectedWarrantyVersion,
        'Asset warranty',
      );

      if (
        warranty.status ===
        AssetWarrantyStatus.VOIDED
      ) {
        throw new ConflictException(
          'Warranty is already voided.',
        );
      }

      const updated =
        await tx.assetWarranty.update({
          where: {
            id: warranty.id,
          },
          data: {
            status:
              AssetWarrantyStatus.VOIDED,
            voidedAt: new Date(),
            voidedById: actor.userId,
            voidReason: reason,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: warranty.assetId,
        entityType: 'ASSET_WARRANTY',
        entityId: warranty.id,
        eventType: 'ASSET_WARRANTY_VOIDED',
        actor,
        reason,
        beforeSnapshot: warranty,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  async listEvidence(
    businessId: string,
    input: {
      assetId?: string | null;
      entityType?: AssetEvidenceEntityType | null;
      entityId?: string | null;
    } = {},
  ) {
    await this.assertEnabled(
      this.prisma,
      businessId,
      null,
    );

    return this.prisma.assetEvidence.findMany({
      where: {
        businessId,
        ...(input.assetId
          ? { assetId: input.assetId }
          : {}),
        ...(input.entityType
          ? { entityType: input.entityType }
          : {}),
        ...(input.entityId
          ? { entityId: input.entityId }
          : {}),
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 300,
    });
  }

  async registerEvidence(
    businessId: string,
    actor: AssetActor,
    dto: CreateAssetEvidenceDto,
  ) {
    const title = clean(dto.title, 240);
    const fileName = clean(dto.fileName, 260);
    const storageProvider = clean(
      dto.storageProvider,
      80,
    );
    const storageKey = clean(
      dto.storageKey,
      1000,
    );

    if (
      !title ||
      !fileName ||
      !storageProvider ||
      !storageKey
    ) {
      throw new BadRequestException(
        'Evidence title, fileName, storageProvider, and storageKey are required.',
      );
    }

    const checksum = optionalText(
      dto.checksumSha256,
      64,
    );

    if (
      checksum &&
      !/^[a-fA-F0-9]{64}$/.test(checksum)
    ) {
      throw new BadRequestException(
        'Evidence checksumSha256 must be a 64-character hexadecimal SHA-256 value.',
      );
    }

    const capturedAt = dto.capturedAt
      ? new Date(dto.capturedAt)
      : null;

    if (
      capturedAt &&
      Number.isNaN(capturedAt.getTime())
    ) {
      throw new BadRequestException(
        'Evidence capturedAt is invalid.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const resolved =
        await this.resolveEvidenceTarget(
          tx,
          businessId,
          dto.entityType,
          dto.entityId,
          dto.assetId || null,
        );

      await this.assertEnabled(
        tx,
        businessId,
        resolved.outletId || null,
      );

      const evidence =
        await tx.assetEvidence.create({
          data: {
            businessId,
            assetId: resolved.assetId,
            entityType: dto.entityType,
            entityId: dto.entityId,
            type: dto.type,
            status:
              AssetEvidenceStatus.ACTIVE,
            title,
            description:
              optionalText(dto.description, 2000),
            fileName,
            mimeType:
              optionalText(dto.mimeType, 160),
            sizeBytes:
              dto.sizeBytes ?? null,
            storageProvider,
            storageKey,
            checksumSha256:
              checksum?.toLowerCase() || null,
            capturedAt,
            createdById: actor.userId,
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: resolved.assetId,
        entityType: 'ASSET_EVIDENCE',
        entityId: evidence.id,
        eventType: 'ASSET_EVIDENCE_REGISTERED',
        actor,
        afterSnapshot: evidence,
      });

      return evidence;
    });
  }

  async voidEvidence(
    businessId: string,
    actor: AssetActor,
    evidenceId: string,
    dto: AssetEvidenceActionDto,
  ) {
    const reason = clean(dto.reason, 1000);

    if (!reason) {
      throw new BadRequestException(
        'Evidence void reason is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const evidence =
        await tx.assetEvidence.findFirst({
          where: {
            id: evidenceId,
            businessId,
          },
        });

      if (!evidence) {
        throw new NotFoundException(
          'Asset evidence not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        null,
      );

      this.assertVersion(
        evidence.version,
        dto.expectedEvidenceVersion,
        'Asset evidence',
      );

      if (
        evidence.status ===
        AssetEvidenceStatus.VOIDED
      ) {
        throw new ConflictException(
          'Evidence is already voided.',
        );
      }

      const updated =
        await tx.assetEvidence.update({
          where: {
            id: evidence.id,
          },
          data: {
            status:
              AssetEvidenceStatus.VOIDED,
            voidedAt: new Date(),
            voidedById: actor.userId,
            voidReason: reason,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: evidence.assetId,
        entityType: 'ASSET_EVIDENCE',
        entityId: evidence.id,
        eventType: 'ASSET_EVIDENCE_VOIDED',
        actor,
        reason,
        beforeSnapshot: evidence,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  async listOpeningBatches(
    businessId: string,
    outletId?: string | null,
  ) {
    await this.assertEnabled(
      this.prisma,
      businessId,
      outletId || null,
    );

    return this.prisma.assetOpeningBatch.findMany({
      where: {
        businessId,
        ...(outletId
          ? { outletId }
          : {}),
      },
      include: {
        _count: {
          select: {
            lines: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      take: 300,
    });
  }

  async getOpeningBatch(
    businessId: string,
    batchId: string,
  ) {
    const batch =
      await this.prisma.assetOpeningBatch.findFirst({
        where: {
          id: batchId,
          businessId,
        },
        include: {
          lines: {
            orderBy: {
              sortOrder: 'asc',
            },
          },
        },
      });

    if (!batch) {
      throw new NotFoundException(
        'Opening Asset batch not found.',
      );
    }

    await this.assertEnabled(
      this.prisma,
      businessId,
      batch.outletId || null,
    );

    return batch;
  }

  async createOpeningBatch(
    businessId: string,
    actor: AssetActor,
    dto: CreateAssetOpeningBatchDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.assertEnabled(
        tx,
        businessId,
        dto.outletId || null,
      );

      const normalizedLines:
        Array<{
          categoryId: string;
          outletId: string | null;
          locationId: string | null;
          assetTag: string | null;
          name: string;
          description: string | null;
          manufacturer: string | null;
          model: string | null;
          serialNumber: string | null;
          ownershipType: AssetOwnershipType;
          observedCondition: AssetCondition;
          sortOrder: number;
        }> = [];

      const seenTags = new Set<string>();

      for (
        const [index, row]
        of dto.lines.entries()
      ) {
        const category =
          await this.requireCategory(
            tx,
            businessId,
            row.categoryId,
            true,
          );

        const outletId =
          row.outletId === undefined
            ? dto.outletId || null
            : row.outletId || null;

        const locationId =
          row.locationId || null;

        await this.validatePlacement(tx, {
          businessId,
          outletId,
          locationId,
        });

        const name = clean(row.name, 180);

        if (!name) {
          throw new BadRequestException(
            `Opening Asset line ${index + 1} requires a name.`,
          );
        }

        const assetTag =
          upper(row.assetTag, 120);

        if (
          category.tagRequired &&
          !assetTag
        ) {
          throw new BadRequestException(
            `Asset tag is required for ${name}.`,
          );
        }

        if (
          assetTag &&
          seenTags.has(assetTag)
        ) {
          throw new BadRequestException(
            `Opening batch contains duplicate Asset tag ${assetTag}.`,
          );
        }

        if (assetTag) {
          seenTags.add(assetTag);

          const existingAsset =
            await tx.asset.findFirst({
              where: {
                businessId,
                assetTag,
              },
              select: {
                id: true,
              },
            });

          if (existingAsset) {
            throw new ConflictException(
              `Asset tag ${assetTag} already exists in the Asset register.`,
            );
          }

          const staged =
            await tx.assetOpeningLine.findFirst({
              where: {
                businessId,
                assetTag,
                batch: {
                  status: {
                    not: AssetOpeningBatchStatus.CANCELLED,
                  },
                },
              },
              select: {
                id: true,
              },
            });

          if (staged) {
            throw new ConflictException(
              `Asset tag ${assetTag} is already present in another open opening batch.`,
            );
          }
        }

        normalizedLines.push({
          categoryId: category.id,
          outletId,
          locationId,
          assetTag,
          name,
          description:
            optionalText(row.description, 1000),
          manufacturer:
            optionalText(row.manufacturer, 180),
          model:
            optionalText(row.model, 180),
          serialNumber:
            optionalText(row.serialNumber, 180),
          ownershipType:
            row.ownershipType ||
            category.defaultOwnershipType ||
            AssetOwnershipType.OWNED,
          observedCondition:
            row.observedCondition ||
            AssetCondition.UNKNOWN,
          sortOrder: index,
        });
      }

      const batch =
        await tx.assetOpeningBatch.create({
          data: {
            businessId,
            batchNumber:
              `AOB-${new Date()
                .toISOString()
                .slice(0, 10)
                .replace(/-/g, '')}-${randomUUID()
                .slice(0, 8)
                .toUpperCase()}`,
            outletId:
              dto.outletId || null,
            sourceType:
              dto.sourceType,
            sourceReference:
              optionalText(
                dto.sourceReference,
                240,
              ),
            notes:
              optionalText(dto.notes, 2000),
            status:
              AssetOpeningBatchStatus.DRAFT,
            createdById: actor.userId,
          },
        });

      for (const line of normalizedLines) {
        await tx.assetOpeningLine.create({
          data: {
            businessId,
            batchId: batch.id,
            categoryId: line.categoryId,
            outletId: line.outletId,
            locationId: line.locationId,
            assetTag: line.assetTag,
            name: line.name,
            description: line.description,
            manufacturer: line.manufacturer,
            model: line.model,
            serialNumber: line.serialNumber,
            ownershipType:
              line.ownershipType,
            observedCondition:
              line.observedCondition,
            status:
              AssetOpeningLineStatus.STAGED,
            sortOrder: line.sortOrder,
          },
        });
      }

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_OPENING_BATCH',
        entityId: batch.id,
        eventType: 'ASSET_OPENING_BATCH_CREATED',
        actor,
        afterSnapshot: {
          batch,
          lineCount: normalizedLines.length,
        },
      });

      return batch;
    });
  }

  async startOpeningVerification(
    businessId: string,
    actor: AssetActor,
    batchId: string,
    dto: AssetOpeningBatchActionDto,
  ) {
    return this.transitionOpeningBatch(
      businessId,
      actor,
      batchId,
      AssetOpeningBatchStatus.DRAFT,
      AssetOpeningBatchStatus.IN_VERIFICATION,
      dto.expectedBatchVersion,
      'ASSET_OPENING_VERIFICATION_STARTED',
      {
        verificationStartedAt:
          new Date(),
        verificationStartedById:
          actor.userId,
      },
      dto.reason,
    );
  }

  async verifyOpeningLine(
    businessId: string,
    actor: AssetActor,
    batchId: string,
    lineId: string,
    dto: VerifyAssetOpeningLineDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const batch =
        await tx.assetOpeningBatch.findFirst({
          where: {
            id: batchId,
            businessId,
          },
        });

      if (!batch) {
        throw new NotFoundException(
          'Opening Asset batch not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        batch.outletId || null,
      );

      if (
        batch.status !==
        AssetOpeningBatchStatus.IN_VERIFICATION
      ) {
        throw new ConflictException(
          'Opening Asset lines can only be verified while batch is IN_VERIFICATION.',
        );
      }

      const line =
        await tx.assetOpeningLine.findFirst({
          where: {
            id: lineId,
            batchId,
            businessId,
          },
        });

      if (!line) {
        throw new NotFoundException(
          'Opening Asset line not found.',
        );
      }

      this.assertVersion(
        line.version,
        dto.expectedLineVersion,
        'Opening Asset line',
      );

      if (
        line.status !==
        AssetOpeningLineStatus.STAGED
      ) {
        throw new ConflictException(
          'Opening Asset line has already been verified.',
        );
      }

      const rejectionReason =
        optionalText(
          dto.rejectionReason,
          1000,
        );

      if (
        !dto.accepted &&
        !rejectionReason
      ) {
        throw new BadRequestException(
          'Rejected opening Asset line requires a rejection reason.',
        );
      }

      const updated =
        await tx.assetOpeningLine.update({
          where: {
            id: line.id,
          },
          data: {
            status: dto.accepted
              ? AssetOpeningLineStatus.VERIFIED
              : AssetOpeningLineStatus.REJECTED,
            verificationNote:
              optionalText(
                dto.verificationNote,
                1000,
              ),
            rejectionReason:
              dto.accepted
                ? null
                : rejectionReason,
            verifiedAt: new Date(),
            verifiedById: actor.userId,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_OPENING_LINE',
        entityId: line.id,
        eventType: dto.accepted
          ? 'ASSET_OPENING_LINE_VERIFIED'
          : 'ASSET_OPENING_LINE_REJECTED',
        actor,
        reason:
          dto.accepted
            ? optionalText(
                dto.verificationNote,
                1000,
              )
            : rejectionReason,
        beforeSnapshot: line,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  async completeOpeningPhysicalVerification(
    businessId: string,
    actor: AssetActor,
    batchId: string,
    dto: AssetOpeningBatchActionDto,
  ) {
    const batch =
      await this.prisma.assetOpeningBatch.findFirst({
        where: {
          id: batchId,
          businessId,
        },
      });

    if (!batch) {
      throw new NotFoundException(
        'Opening Asset batch not found.',
      );
    }

    await this.assertEnabled(
      this.prisma,
      businessId,
      batch.outletId || null,
    );

    if (
      batch.status !==
      AssetOpeningBatchStatus.IN_VERIFICATION
    ) {
      throw new ConflictException(
        'Only an IN_VERIFICATION opening batch can be completed.',
      );
    }

    const [stagedCount, verifiedCount] =
      await Promise.all([
        this.prisma.assetOpeningLine.count({
          where: {
            batchId,
            status:
              AssetOpeningLineStatus.STAGED,
          },
        }),
        this.prisma.assetOpeningLine.count({
          where: {
            batchId,
            status:
              AssetOpeningLineStatus.VERIFIED,
          },
        }),
      ]);

    if (stagedCount > 0) {
      throw new ConflictException(
        `Opening Asset batch still has ${stagedCount} unverified line(s).`,
      );
    }

    if (verifiedCount < 1) {
      throw new ConflictException(
        'Opening Asset batch requires at least one physically verified line.',
      );
    }

    return this.transitionOpeningBatch(
      businessId,
      actor,
      batchId,
      AssetOpeningBatchStatus.IN_VERIFICATION,
      AssetOpeningBatchStatus.VERIFIED,
      dto.expectedBatchVersion,
      'ASSET_OPENING_PHYSICAL_VERIFICATION_COMPLETED',
      {
        verifiedAt: new Date(),
        verifiedById: actor.userId,
      },
      dto.reason,
    );
  }

  async cancelOpeningBatch(
    businessId: string,
    actor: AssetActor,
    batchId: string,
    dto: AssetOpeningBatchActionDto,
  ) {
    const reason = clean(
      dto.reason,
      1000,
    );

    if (!reason) {
      throw new BadRequestException(
        'Opening Asset batch cancellation reason is required.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const batch =
        await tx.assetOpeningBatch.findFirst({
          where: {
            id: batchId,
            businessId,
          },
        });

      if (!batch) {
        throw new NotFoundException(
          'Opening Asset batch not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        batch.outletId || null,
      );

      this.assertVersion(
        batch.version,
        dto.expectedBatchVersion,
        'Opening Asset batch',
      );

      if (
        batch.status ===
        AssetOpeningBatchStatus.CANCELLED
      ) {
        throw new ConflictException(
          'Opening Asset batch is already cancelled.',
        );
      }

      if (
        batch.status ===
        AssetOpeningBatchStatus.ACTIVATED
      ) {
        throw new ConflictException(
          'Activated opening Asset batches cannot be cancelled. Use governed Finance reversal/correction while preserving the physical Asset.',
        );
      }

      const openFinanceLinks =
        await tx.assetOpeningFinancialLink.count({
          where: {
            openingLine: {
              batchId: batch.id,
              businessId,
            },
            openSlot: 'OPEN',
            status: {
              in: [
                AssetOpeningFinancialLinkStatus.REQUESTED,
                AssetOpeningFinancialLinkStatus.PREPARED,
              ],
            },
          },
        });

      if (openFinanceLinks > 0) {
        throw new ConflictException(
          'Cancel the pre-final opening Finance reconciliation request(s) before cancelling this opening Asset batch.',
        );
      }

      const updated =
        await tx.assetOpeningBatch.update({
          where: {
            id: batch.id,
          },
          data: {
            status:
              AssetOpeningBatchStatus.CANCELLED,
            cancelledAt: new Date(),
            cancelledById: actor.userId,
            cancellationReason: reason,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_OPENING_BATCH',
        entityId: batch.id,
        eventType: 'ASSET_OPENING_BATCH_CANCELLED',
        actor,
        reason,
        beforeSnapshot: batch,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  async auditEvents(businessId: string, assetId: string) {
    await this.requireAsset(this.prisma, businessId, assetId);
    await this.assertEnabled(this.prisma, businessId, null);

    return this.prisma.assetAuditEvent.findMany({
      where: {
        businessId,
        assetId,
      },
      orderBy: { occurredAt: 'desc' },
      take: 200,
    });
  }

  private async transition(
    businessId: string,
    actor: AssetActor,
    assetId: string,
    allowedFrom: AssetLifecycleStatus[],
    target: AssetLifecycleStatus,
    eventType: string,
    expectedVersion?: number,
    reason?: string,
    extraData: Prisma.AssetUpdateInput = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.requireAsset(tx, businessId, assetId);

      await this.assertEnabled(
        tx,
        businessId,
        current.outletId || null,
      );

      if (!allowedFrom.includes(current.lifecycleStatus)) {
        throw new ConflictException(
          `Asset cannot move from ${current.lifecycleStatus} to ${target}.`,
        );
      }

      this.assertVersion(
        current.version,
        expectedVersion,
        'Asset',
      );

      const updated = await tx.asset.update({
        where: { id: current.id },
        data: {
          ...extraData,
          lifecycleStatus: target,
          version: { increment: 1 },
        },
      });

      await this.audit(tx, {
        businessId,
        assetId: current.id,
        entityType: 'ASSET',
        entityId: current.id,
        eventType,
        actor,
        reason: optionalText(reason, 500),
        beforeSnapshot: current,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  private async assertEnabled(
    db: Tx | PrismaService,
    businessId: string,
    outletId: string | null,
  ) {
    const businessSetting = await db.businessModuleSetting.findUnique({
      where: {
        businessId_moduleKey: {
          businessId,
          moduleKey: 'ASSETS',
        },
      },
      select: { isEnabled: true },
    });

    if (!businessSetting?.isEnabled) {
      throw new ForbiddenException(
        'Assets module is not enabled for this business.',
      );
    }

    if (outletId) {
      const outletSetting = await db.outletModuleSetting.findUnique({
        where: {
          outletId_moduleKey: {
            outletId,
            moduleKey: 'ASSETS',
          },
        },
        select: {
          businessId: true,
          isEnabled: true,
        },
      });

      if (
        outletSetting &&
        (
          outletSetting.businessId !== businessId ||
          !outletSetting.isEnabled
        )
      ) {
        throw new ForbiddenException(
          'Assets module is not enabled for this outlet.',
        );
      }
    }
  }

  private async requireCategory(
    db: Tx | PrismaService,
    businessId: string,
    id: string,
    activeOnly: boolean,
  ) {
    const category = await db.assetCategory.findFirst({
      where: {
        id,
        businessId,
        ...(activeOnly ? { isActive: true } : {}),
      },
    });

    if (!category) {
      throw new NotFoundException('Asset category not found.');
    }

    return category;
  }

  private async requireAsset(
    db: Tx | PrismaService,
    businessId: string,
    id: string,
  ) {
    const asset = await db.asset.findFirst({
      where: { id, businessId },
    });

    if (!asset) {
      throw new NotFoundException('Asset not found.');
    }

    return asset;
  }

  private async validatePlacement(
    db: Tx | PrismaService,
    input: {
      businessId: string;
      outletId: string | null;
      locationId: string | null;
    },
  ) {
    if (input.outletId) {
      const outlet = await db.outlet.findFirst({
        where: {
          id: input.outletId,
          businessId: input.businessId,
        },
        select: { id: true },
      });

      if (!outlet) {
        throw new BadRequestException(
          'Asset outlet must belong to the same business.',
        );
      }
    }

    if (!input.locationId) {
      return;
    }

    const location = await db.operationalLocation.findFirst({
      where: {
        id: input.locationId,
        businessId: input.businessId,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        outletId: true,
      },
    });

    if (!location) {
      throw new BadRequestException(
        'Asset operational location is invalid or inactive.',
      );
    }

    if (
      location.outletId &&
      location.outletId !== input.outletId
    ) {
      throw new BadRequestException(
        'Asset location belongs to a different outlet.',
      );
    }
  }




  private async resolveEvidenceTarget(
    db: Tx,
    businessId: string,
    entityType: AssetEvidenceEntityType,
    entityId: string,
    explicitAssetId: string | null,
  ): Promise<{
    assetId: string | null;
    outletId: string | null;
  }> {
    const normalizedEntityId =
      clean(entityId, 160);

    if (!normalizedEntityId) {
      throw new BadRequestException(
        'Evidence entityId is required.',
      );
    }

    if (
      entityType ===
      AssetEvidenceEntityType.ASSET
    ) {
      const asset = await this.requireAsset(
        db,
        businessId,
        normalizedEntityId,
      );

      if (
        explicitAssetId &&
        explicitAssetId !== asset.id
      ) {
        throw new BadRequestException(
          'Evidence assetId does not match ASSET entityId.',
        );
      }

      return {
        assetId: asset.id,
        outletId: asset.outletId || null,
      };
    }

    if (
      entityType ===
      AssetEvidenceEntityType.WARRANTY
    ) {
      const warranty =
        await db.assetWarranty.findFirst({
          where: {
            id: normalizedEntityId,
            businessId,
          },
          include: {
            asset: {
              select: {
                outletId: true,
              },
            },
          },
        });

      if (!warranty) {
        throw new NotFoundException(
          'Evidence warranty target not found.',
        );
      }

      if (
        explicitAssetId &&
        explicitAssetId !== warranty.assetId
      ) {
        throw new BadRequestException(
          'Evidence assetId does not match warranty Asset.',
        );
      }

      return {
        assetId: warranty.assetId,
        outletId:
          warranty.asset.outletId || null,
      };
    }

    if (
      entityType ===
      AssetEvidenceEntityType.OPENING_LINE
    ) {
      const line =
        await db.assetOpeningLine.findFirst({
          where: {
            id: normalizedEntityId,
            businessId,
          },
          select: {
            outletId: true,
          },
        });

      if (!line) {
        throw new NotFoundException(
          'Evidence opening-line target not found.',
        );
      }

      if (explicitAssetId) {
        throw new BadRequestException(
          'Opening-line evidence cannot claim an activated Asset before opening activation authority exists.',
        );
      }

      return {
        assetId: null,
        outletId: line.outletId || null,
      };
    }

    if (
      entityType ===
      AssetEvidenceEntityType.INCIDENT
    ) {
      const incident =
        await db.assetIncident.findFirst({
          where: {
            id: normalizedEntityId,
            businessId,
          },
          include: {
            asset: {
              select: {
                outletId: true,
              },
            },
          },
        });

      if (!incident) {
        throw new NotFoundException(
          'Evidence incident target not found.',
        );
      }

      if (
        explicitAssetId &&
        explicitAssetId !== incident.assetId
      ) {
        throw new BadRequestException(
          'Evidence assetId does not match incident Asset.',
        );
      }

      return {
        assetId: incident.assetId,
        outletId:
          incident.asset.outletId || null,
      };
    }

    if (
      entityType ===
      AssetEvidenceEntityType.VERIFICATION_LINE
    ) {
      const line =
        await db.assetVerificationLine.findFirst({
          where: {
            id: normalizedEntityId,
            session: {
              businessId,
            },
          },
          include: {
            asset: {
              select: {
                id: true,
                outletId: true,
              },
            },
          },
        });

      if (!line) {
        throw new NotFoundException(
          'Evidence verification-line target not found.',
        );
      }

      if (
        explicitAssetId &&
        explicitAssetId !== line.asset.id
      ) {
        throw new BadRequestException(
          'Evidence assetId does not match verification-line Asset.',
        );
      }

      return {
        assetId: line.asset.id,
        outletId:
          line.asset.outletId || null,
      };
    }

    if (explicitAssetId) {
      const asset = await this.requireAsset(
        db,
        businessId,
        explicitAssetId,
      );

      return {
        assetId: asset.id,
        outletId: asset.outletId || null,
      };
    }

    return {
      assetId: null,
      outletId: null,
    };
  }

  private async transitionOpeningBatch(
    businessId: string,
    actor: AssetActor,
    batchId: string,
    from: AssetOpeningBatchStatus,
    to: AssetOpeningBatchStatus,
    expectedVersion: number | undefined,
    eventType: string,
    extraData: Prisma.AssetOpeningBatchUpdateInput,
    reason?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const batch =
        await tx.assetOpeningBatch.findFirst({
          where: {
            id: batchId,
            businessId,
          },
        });

      if (!batch) {
        throw new NotFoundException(
          'Opening Asset batch not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        batch.outletId || null,
      );

      if (batch.status !== from) {
        throw new ConflictException(
          `Opening Asset batch cannot move from ${batch.status} to ${to}.`,
        );
      }

      this.assertVersion(
        batch.version,
        expectedVersion,
        'Opening Asset batch',
      );

      const updated =
        await tx.assetOpeningBatch.update({
          where: {
            id: batch.id,
          },
          data: {
            ...extraData,
            status: to,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_OPENING_BATCH',
        entityId: batch.id,
        eventType,
        actor,
        reason:
          optionalText(reason, 1000),
        beforeSnapshot: batch,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  private async transitionVerificationSession(
    businessId: string,
    actor: AssetActor,
    sessionId: string,
    from: AssetVerificationSessionStatus,
    to: AssetVerificationSessionStatus,
    expectedVersion: number | undefined,
    eventType: string,
    extraData: Prisma.AssetVerificationSessionUpdateInput,
    reason?: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const session =
        await tx.assetVerificationSession.findFirst({
          where: { id: sessionId, businessId },
        });

      if (!session) {
        throw new NotFoundException(
          'Asset verification session not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        session.outletId || null,
      );

      if (session.status !== from) {
        throw new ConflictException(
          `Verification session cannot move from ${session.status} to ${to}.`,
        );
      }

      this.assertVersion(
        session.version,
        expectedVersion,
        'Asset verification session',
      );

      const updated =
        await tx.assetVerificationSession.update({
          where: { id: session.id },
          data: {
            ...extraData,
            status: to,
            version: { increment: 1 },
          },
        });

      await this.audit(tx, {
        businessId,
        entityType: 'ASSET_VERIFICATION_SESSION',
        entityId: session.id,
        eventType,
        actor,
        reason: optionalText(reason, 500),
        beforeSnapshot: session,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  private async transitionIncident(
    businessId: string,
    actor: AssetActor,
    incidentId: string,
    from: AssetIncidentStatus,
    to: AssetIncidentStatus,
    expectedVersion: number | undefined,
    eventType: string,
    extraData: Prisma.AssetIncidentUpdateInput,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const incident =
        await tx.assetIncident.findFirst({
          where: { id: incidentId, businessId },
        });

      if (!incident) {
        throw new NotFoundException(
          'Asset incident not found.',
        );
      }

      const asset = await this.requireAsset(
        tx,
        businessId,
        incident.assetId,
      );

      await this.assertEnabled(
        tx,
        businessId,
        asset.outletId || null,
      );

      if (incident.status !== from) {
        throw new ConflictException(
          `Asset incident cannot move from ${incident.status} to ${to}.`,
        );
      }

      this.assertVersion(
        incident.version,
        expectedVersion,
        'Asset incident',
      );

      const updated =
        await tx.assetIncident.update({
          where: { id: incident.id },
          data: {
            ...extraData,
            status: to,
            version: { increment: 1 },
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: incident.assetId,
        entityType: 'ASSET_INCIDENT',
        entityId: incident.id,
        eventType,
        actor,
        beforeSnapshot: incident,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  private assertAssetCustodyEligible(
    lifecycleStatus: AssetLifecycleStatus,
  ) {
    if (
      lifecycleStatus ===
        AssetLifecycleStatus.CANCELLED ||
      lifecycleStatus ===
        AssetLifecycleStatus.DISPOSED
    ) {
      throw new ConflictException(
        `Custody and transfer actions are not allowed while Asset is ${lifecycleStatus}.`,
      );
    }
  }

  private async assertNoOpenTransfer(
    db: Tx | PrismaService,
    businessId: string,
    assetId: string,
  ) {
    const open =
      await db.assetTransfer.findFirst({
        where: {
          businessId,
          assetId,
          openSlot: 'OPEN',
        },
        select: {
          id: true,
          transferNumber: true,
          status: true,
        },
      });

    if (open) {
      throw new ConflictException(
        `Asset already has open transfer ${open.transferNumber} (${open.status}).`,
      );
    }
  }

  private async transitionTransfer(
    businessId: string,
    actor: AssetActor,
    transferId: string,
    allowedFrom: AssetTransferStatus,
    target: AssetTransferStatus,
    eventType: string,
    expectedVersion?: number,
    reason?: string,
    extraData: Prisma.AssetTransferUpdateInput = {},
  ) {
    return this.prisma.$transaction(async (tx) => {
      const transfer =
        await tx.assetTransfer.findFirst({
          where: {
            id: transferId,
            businessId,
          },
        });

      if (!transfer) {
        throw new NotFoundException(
          'Asset transfer not found.',
        );
      }

      await this.assertEnabled(
        tx,
        businessId,
        transfer.fromOutletId ||
          transfer.toOutletId ||
          null,
      );

      if (transfer.status !== allowedFrom) {
        throw new ConflictException(
          `Asset transfer cannot move from ${transfer.status} to ${target}.`,
        );
      }

      this.assertVersion(
        transfer.version,
        expectedVersion,
        'Asset transfer',
      );

      const updated =
        await tx.assetTransfer.update({
          where: {
            id: transfer.id,
          },
          data: {
            ...extraData,
            status: target,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit(tx, {
        businessId,
        assetId: transfer.assetId,
        entityType: 'ASSET_TRANSFER',
        entityId: transfer.id,
        eventType,
        actor,
        reason: optionalText(reason, 500),
        beforeSnapshot: transfer,
        afterSnapshot: updated,
      });

      return updated;
    });
  }

  private assertVersion(
    currentVersion: number,
    expectedVersion: number | undefined,
    label: string,
  ) {
    if (
      expectedVersion !== undefined &&
      currentVersion !== expectedVersion
    ) {
      throw new ConflictException(
        `${label} changed since it was loaded.`,
      );
    }
  }

  private async audit(
    tx: Tx,
    input: {
      businessId: string;
      assetId?: string | null;
      entityType: string;
      entityId: string;
      eventType: string;
      actor: AssetActor;
      reason?: string | null;
      beforeSnapshot?: unknown;
      afterSnapshot?: unknown;
    },
  ) {
    await tx.assetAuditEvent.create({
      data: {
        businessId: input.businessId,
        assetId: input.assetId || null,
        entityType: input.entityType,
        entityId: input.entityId,
        eventType: input.eventType,
        actorUserId: input.actor.userId,
        reason: input.reason || null,
        beforeSnapshot:
          input.beforeSnapshot === undefined
            ? undefined
            : (input.beforeSnapshot as Prisma.InputJsonValue),
        afterSnapshot:
          input.afterSnapshot === undefined
            ? undefined
            : (input.afterSnapshot as Prisma.InputJsonValue),
      },
    });
  }
}
