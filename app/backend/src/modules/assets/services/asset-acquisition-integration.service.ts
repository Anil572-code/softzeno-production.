import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AssetAcquisitionIntakeStatus,
  AssetOwnershipType,
  AssetSourceType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';

export type ProcurementCapitalAssetAvailableForIntakeV1 = {
  schemaVersion: '1.0';
  eventType: 'PROCUREMENT_CAPITAL_ASSET_AVAILABLE_FOR_INTAKE_V1';
  businessId: string;
  outletId?: string | null;
  acceptanceId: string;
  acceptanceNumber: string;
  purchaseOrderId: string;
  purchaseOrderNumber?: string | null;
  postedAt: string;
  actorUserId: string;
  lines: Array<{
    acceptanceLineId: string;
    purchaseOrderLineId: string;
    description: string;
    acceptedQuantity: number;
    assetCategoryId?: string | null;
    operationalLocationId?: string | null;
    note?: string | null;
  }>;
};

export type ProcurementCapitalAssetIntakeResultV1 = {
  schemaVersion: '1.0';
  status: 'NOT_ENABLED' | 'DELIVERED';
  intakes: Array<{
    acceptanceLineId: string;
    purchaseOrderLineId: string;
    assetIntakeId: string;
    sourceKey: string;
  }>;
};

@Injectable()
export class AssetAcquisitionIntegrationService {
  constructor(private readonly prisma: PrismaService) {}

  private clean(value: unknown) {
    const normalized = String(value ?? '').trim();
    return normalized || null;
  }

  private async assetsEnabled(
    businessId: string,
    outletId: string | null,
  ) {
    const businessSetting =
      await this.prisma.businessModuleSetting.findUnique({
        where: {
          businessId_moduleKey: {
            businessId,
            moduleKey: 'ASSETS',
          },
        },
        select: { isEnabled: true },
      });

    if (!businessSetting?.isEnabled) {
      return false;
    }

    if (!outletId) {
      return true;
    }

    const outletSetting =
      await this.prisma.outletModuleSetting.findUnique({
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

    return (
      !outletSetting ||
      (
        outletSetting.businessId === businessId &&
        outletSetting.isEnabled
      )
    );
  }

  async acceptProcurementCapitalAssetAvailableForIntakeV1(
    command: ProcurementCapitalAssetAvailableForIntakeV1,
  ): Promise<ProcurementCapitalAssetIntakeResultV1> {
    if (
      command.schemaVersion !== '1.0' ||
      command.eventType !==
        'PROCUREMENT_CAPITAL_ASSET_AVAILABLE_FOR_INTAKE_V1'
    ) {
      throw new BadRequestException(
        'Unsupported Procurement capital-asset intake contract.',
      );
    }

    const outletId = this.clean(command.outletId);

    if (
      !(await this.assetsEnabled(
        command.businessId,
        outletId,
      ))
    ) {
      return {
        schemaVersion: '1.0',
        status: 'NOT_ENABLED',
        intakes: [],
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const intakes:
        ProcurementCapitalAssetIntakeResultV1['intakes'] = [];

      for (const line of command.lines) {
        if (
          !Number.isInteger(line.acceptedQuantity) ||
          line.acceptedQuantity < 1 ||
          line.acceptedQuantity > 1000
        ) {
          throw new BadRequestException(
            'Accepted capital-asset quantity must be a whole number between 1 and 1000.',
          );
        }

        const categoryId = this.clean(
          line.assetCategoryId,
        );

        if (!categoryId) {
          throw new BadRequestException(
            `Asset category mapping is required for ${line.description}.`,
          );
        }

        const category =
          await tx.assetCategory.findFirst({
            where: {
              id: categoryId,
              businessId: command.businessId,
              isActive: true,
            },
            select: {
              id: true,
              defaultOwnershipType: true,
            },
          });

        if (!category) {
          throw new NotFoundException(
            `Asset category mapping was not found for ${line.description}.`,
          );
        }

        const operationalLocationId =
          this.clean(
            line.operationalLocationId,
          );

        if (operationalLocationId) {
          const location =
            await tx.operationalLocation.findFirst({
              where: {
                id: operationalLocationId,
                businessId: command.businessId,
                status: 'ACTIVE',
              },
              select: {
                id: true,
                outletId: true,
              },
            });

          if (!location) {
            throw new BadRequestException(
              `Operational Asset location is invalid for ${line.description}.`,
            );
          }

          if (
            location.outletId &&
            location.outletId !== outletId
          ) {
            throw new BadRequestException(
              `Operational Asset location belongs to a different outlet for ${line.description}.`,
            );
          }
        }

        const sourceKey = [
          'PROCUREMENT',
          'CAPITAL_ASSET_ACCEPTANCE',
          command.acceptanceId,
          line.acceptanceLineId,
        ].join(':');

        const existing =
          await tx.assetAcquisitionIntake.findFirst({
            where: {
              businessId: command.businessId,
              sourceKey,
            },
            select: {
              id: true,
            },
          });

        if (existing) {
          intakes.push({
            acceptanceLineId:
              line.acceptanceLineId,
            purchaseOrderLineId:
              line.purchaseOrderLineId,
            assetIntakeId: existing.id,
            sourceKey,
          });
          continue;
        }

        const intake =
          await tx.assetAcquisitionIntake.create({
            data: {
              businessId:
                command.businessId,
              outletId,
              categoryId,
              currentLocationId:
                operationalLocationId,
              sourceType:
                AssetSourceType.PROCUREMENT,
              sourceModule: 'PROCUREMENT',
              sourceKey,
              sourceEntityType:
                'PROCUREMENT_CAPITAL_ASSET_ACCEPTANCE',
              sourceEntityId:
                command.acceptanceId,
              sourceLineId:
                line.acceptanceLineId,
              sourceReference:
                command.acceptanceNumber,
              itemName:
                this.clean(line.description)
                  ?.slice(0, 180) ||
                'Procured capital asset',
              description:
                this.clean(line.note)
                  ?.slice(0, 500),
              quantityExpected:
                line.acceptedQuantity,
              quantityRegistered: 0,
              ownershipType:
                category.defaultOwnershipType ||
                AssetOwnershipType.OWNED,
              status:
                AssetAcquisitionIntakeStatus.PENDING,
              notes:
                [
                  command.purchaseOrderNumber
                    ? `PO ${command.purchaseOrderNumber}`
                    : null,
                  this.clean(line.note),
                ]
                  .filter(Boolean)
                  .join(' | ')
                  .slice(0, 1000) ||
                null,
              createdById:
                command.actorUserId,
            },
          });

        await tx.assetAuditEvent.create({
          data: {
            businessId:
              command.businessId,
            assetId: null,
            entityType:
              'ASSET_ACQUISITION_INTAKE',
            entityId: intake.id,
            eventType:
              'PROCUREMENT_CAPITAL_ASSET_INTAKE_ACCEPTED_V1',
            actorUserId:
              command.actorUserId,
            afterSnapshot: {
              sourceKey,
              acceptanceId:
                command.acceptanceId,
              acceptanceNumber:
                command.acceptanceNumber,
              purchaseOrderId:
                command.purchaseOrderId,
              purchaseOrderLineId:
                line.purchaseOrderLineId,
              quantityExpected:
                line.acceptedQuantity,
            } as Prisma.InputJsonValue,
          },
        });

        intakes.push({
          acceptanceLineId:
            line.acceptanceLineId,
          purchaseOrderLineId:
            line.purchaseOrderLineId,
          assetIntakeId: intake.id,
          sourceKey,
        });
      }

      return {
        schemaVersion: '1.0',
        status: 'DELIVERED',
        intakes,
      };
    });
  }
}
