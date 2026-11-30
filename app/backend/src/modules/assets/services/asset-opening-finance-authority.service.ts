import { createHash } from "crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import {
  AssetLifecycleStatus,
  AssetOpeningBatchStatus,
  AssetOpeningFinancialLinkStatus,
  AssetOpeningLineStatus,
  AssetOwnershipType,
  AssetSourceType,
  FinanceFixedAssetDepreciationMethod,
  PlatformModuleKey,
  Prisma,
} from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
  FinanceOpeningFixedAssetAuthorityService,
  FinanceOpeningFixedAssetPrepareInput,
} from "../../finance/services/finance-opening-fixed-asset-authority.service";
import {
  ActivateAssetOpeningPhysicalOnlyDto,
  AssetOpeningFinanceActionDto,
  PrepareAssetOpeningFinanceDto,
} from "../dto/assets.dto";

type AssetOpeningActor = {
  userId: string;
  email?: string | null;
  role?: string | null;
};

@Injectable()
export class AssetOpeningFinanceAuthorityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly financeOpeningFixedAssets: FinanceOpeningFixedAssetAuthorityService,
  ) {}

  async status(
    businessId: string,
    batchId: string,
    lineId?: string | null,
  ) {
    const batch = await this.requireOpeningBatch(
      businessId,
      batchId,
    );

    await this.assertAssetsEnabled(
      businessId,
      batch.outletId || null,
    );

    const financeEnabled =
      await this.isFinanceEnabled(businessId);

    const links =
      await this.prisma.assetOpeningFinancialLink.findMany({
        where: {
          businessId,
          openingLine: {
            batchId,
          },
          ...(lineId
            ? {
                openingLineId: lineId,
              }
            : {}),
        },
        orderBy: [
          {
            openingLineId: "asc",
          },
          {
            attemptNumber: "desc",
          },
        ],
        take: 500,
      });

    return {
      contractVersion:
        FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
      financeEnabled,
      integrationStatus:
        financeEnabled
          ? "ENABLED"
          : "NOT_ENABLED",
      batchStatus:
        batch.status,
      links,
    };
  }

  async prepare(
    businessId: string,
    actor: AssetOpeningActor,
    batchId: string,
    lineId: string,
    dto: PrepareAssetOpeningFinanceDto,
  ) {
    this.assertFinanceActor(actor);

    const line = await this.requireEligibleOpeningLine(
      businessId,
      batchId,
      lineId,
    );

    await this.assertAssetsEnabled(
      businessId,
      line.batch.outletId || null,
    );

    if (
      !await this.isFinanceEnabled(
        businessId,
      )
    ) {
      return {
        contractVersion:
          FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
        integrationStatus:
          "NOT_ENABLED",
        link: null,
      };
    }

    if (
      line.ownershipType !==
      AssetOwnershipType.OWNED
    ) {
      throw new ConflictException(
        "Opening Finance fixed-asset reconciliation is available only for OWNED physical Assets. Other ownership types require their dedicated accounting treatment.",
      );
    }

    if (
      dto.expectedLineVersion !== undefined &&
      dto.expectedLineVersion !== line.version
    ) {
      throw new ConflictException(
        "Opening Asset line changed concurrently. Refresh and retry.",
      );
    }

    const normalized =
      this.normalizePrepareInput(
        line,
        dto,
      );

    if (line.activatedAsset) {
      if (
        line.activatedAsset.assetNumber !==
          normalized.assetNumber ||
        !line.activatedAsset.availableForUseDate ||
        line.activatedAsset.availableForUseDate.getTime() !==
          normalized.availableForUseDate.getTime()
      ) {
        throw new ConflictException(
          "Already activated physical opening Asset does not match the requested asset number / available-for-use date. Correct the physical record before Finance backfill.",
        );
      }
    } else {
      await this.assertPhysicalIdentityAvailable(
        businessId,
        line,
        normalized.assetNumber,
      );
    }

    const fingerprint =
      this.requestFingerprint({
        businessId,
        batchId,
        lineId,
        assetNumber:
          normalized.assetNumber,
        availableForUseDate:
          normalized.availableForUseDate.toISOString(),
        fiscalYearId:
          normalized.fiscalYearId,
        accountingPeriodId:
          normalized.accountingPeriodId,
        cutoverDate:
          normalized.cutoverDate.toISOString(),
        acquisitionDate:
          normalized.acquisitionDate.toISOString(),
        depreciationResumeDate:
          normalized.depreciationResumeDate.toISOString(),
        acquisitionCost:
          normalized.acquisitionCost.toFixed(2),
        openingAccumulatedDepreciation:
          normalized.openingAccumulatedDepreciation.toFixed(2),
        residualValue:
          normalized.residualValue.toFixed(2),
        depreciationMethod:
          normalized.depreciationMethod,
        remainingUsefulLifeMonths:
          normalized.remainingUsefulLifeMonths,
        annualRatePercent:
          normalized.annualRatePercent?.toFixed(4) ??
          null,
      });

    const active =
      await this.prisma.assetOpeningFinancialLink.findFirst({
        where: {
          businessId,
          openingLineId:
            line.id,
          activeSlot:
            "ACTIVE",
          status:
            AssetOpeningFinancialLinkStatus.ACTIVE,
        },
      });

    if (active) {
      throw new ConflictException(
        "Opening Asset line already has an ACTIVE Finance reconciliation link.",
      );
    }

    const existingOpen =
      await this.prisma.assetOpeningFinancialLink.findFirst({
        where: {
          businessId,
          openingLineId:
            line.id,
          openSlot:
            "OPEN",
        },
      });

    if (existingOpen) {
      if (
        existingOpen.requestFingerprint !==
          fingerprint
      ) {
        throw new ConflictException(
          "Opening Asset line already has an open Finance reconciliation request with different accounting inputs. Cancel that pre-final request before creating another.",
        );
      }

      if (
        existingOpen.status ===
        AssetOpeningFinancialLinkStatus.PREPARED
      ) {
        return {
          contractVersion:
            FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
          integrationStatus:
            "PREPARED",
          link:
            existingOpen,
        };
      }

      if (
        existingOpen.status !==
        AssetOpeningFinancialLinkStatus.REQUESTED
      ) {
        throw new ConflictException(
          `Opening Finance link in ${existingOpen.status} status cannot be prepared.`,
        );
      }

      return this.prepareExistingRequested(
        businessId,
        actor,
        line,
        existingOpen,
      );
    }

    const latest =
      await this.prisma.assetOpeningFinancialLink.findFirst({
        where: {
          businessId,
          openingLineId:
            line.id,
        },
        orderBy: {
          attemptNumber:
            "desc",
        },
        select: {
          attemptNumber: true,
        },
      });

    const attemptNumber =
      (latest?.attemptNumber ?? 0) + 1;

    const financeOpeningBalanceBatchNumber =
      this.financeOpeningBatchNumber(
        line.id,
        attemptNumber,
      );

    const financeAssetCode =
      this.financeAssetCode(
        normalized.assetNumber,
        line.id,
        attemptNumber,
      );

    const requested =
      await this.prisma.assetOpeningFinancialLink.create({
        data: {
          businessId,
          openingLineId:
            line.id,
          attemptNumber,
          contractVersion:
            FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
          status:
            AssetOpeningFinancialLinkStatus.REQUESTED,
          openSlot:
            "OPEN",
          financeOpeningBalanceBatchNumber,
          financeAssetCode,
          assetNumber:
            normalized.assetNumber,
          availableForUseDate:
            normalized.availableForUseDate,
          fiscalYearId:
            normalized.fiscalYearId,
          accountingPeriodId:
            normalized.accountingPeriodId,
          cutoverDate:
            normalized.cutoverDate,
          acquisitionDate:
            normalized.acquisitionDate,
          depreciationResumeDate:
            normalized.depreciationResumeDate,
          acquisitionCost:
            normalized.acquisitionCost,
          openingAccumulatedDepreciation:
            normalized.openingAccumulatedDepreciation,
          residualValue:
            normalized.residualValue,
          depreciationMethod:
            normalized.depreciationMethod,
          remainingUsefulLifeMonths:
            normalized.remainingUsefulLifeMonths,
          annualRatePercent:
            normalized.annualRatePercent,
          requestFingerprint:
            fingerprint,
          preparedById:
            actor.userId,
          preparedByName:
            actor.email || null,
        },
      });

    await this.audit({
      businessId,
      assetId:
        line.activatedAssetId,
      entityId:
        requested.id,
      eventType:
        "ASSET_OPENING_FINANCE_REQUESTED",
      actor,
      reason:
        this.optionalText(
          dto.reason,
          1000,
        ),
      afterSnapshot:
        this.linkSnapshot(
          requested,
        ),
    });

    return this.prepareExistingRequested(
      businessId,
      actor,
      line,
      requested,
    );
  }

  async finalize(
    businessId: string,
    actor: AssetOpeningActor,
    batchId: string,
    lineId: string,
    dto: AssetOpeningFinanceActionDto,
  ) {
    this.assertFinanceActor(actor);

    const line = await this.requireEligibleOpeningLine(
      businessId,
      batchId,
      lineId,
    );

    await this.assertAssetsEnabled(
      businessId,
      line.batch.outletId || null,
    );

    if (
      !await this.isFinanceEnabled(
        businessId,
      )
    ) {
      return {
        contractVersion:
          FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
        integrationStatus:
          "NOT_ENABLED",
        link: null,
      };
    }

    const foundLink =
      await this.prisma.assetOpeningFinancialLink.findFirst({
        where: {
          businessId,
          openingLineId:
            line.id,
          openSlot:
            "OPEN",
        },
        orderBy: {
          attemptNumber:
            "desc",
        },
      });

    if (!foundLink) {
      const active =
        await this.prisma.assetOpeningFinancialLink.findFirst({
          where: {
            businessId,
            openingLineId:
              line.id,
            activeSlot:
              "ACTIVE",
          },
          orderBy: {
            attemptNumber:
              "desc",
          },
        });

      if (
        active?.status ===
        AssetOpeningFinancialLinkStatus.ACTIVE
      ) {
        return {
          contractVersion:
            FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
          integrationStatus:
            "ACTIVE",
          link:
            active,
        };
      }

      throw new NotFoundException(
        "Opening Asset line has no pre-final Finance reconciliation request.",
      );
    }

    let currentLink = foundLink;

    if (
      dto.expectedLinkVersion !== undefined &&
      dto.expectedLinkVersion !==
        currentLink.version
    ) {
      throw new ConflictException(
        "Opening Finance link changed concurrently. Refresh and retry.",
      );
    }

    if (
      currentLink.preparedById ===
      actor.userId
    ) {
      throw new ConflictException(
        "ASSET-I9 maker-checker control requires a different authorized user to finalize opening fixed-asset accounting.",
      );
    }

    if (
      currentLink.status ===
      AssetOpeningFinancialLinkStatus.REQUESTED
    ) {
      const prepared =
        await this.prepareExistingRequested(
          businessId,
          {
            userId:
              currentLink.preparedById,
            email:
              currentLink.preparedByName,
            role:
              "ACCOUNTANT",
          },
          line,
          currentLink,
        );
      currentLink =
        prepared.link;
    }

    if (
      currentLink.status !==
      AssetOpeningFinancialLinkStatus.PREPARED ||
      !currentLink.financeOpeningBalanceBatchId
    ) {
      throw new ConflictException(
        `Only a PREPARED opening Finance link can be finalized; current status=${currentLink.status}.`,
      );
    }

    const reason =
      this.requiredText(
        dto.reason,
        "Opening Finance finalization reason",
        1000,
      );

    const financeAsset =
      await this.financeOpeningFixedAssets.finalize(
        businessId,
        this.financeInput(
          line,
          currentLink,
        ),
        this.financeActor(
          actor,
          reason,
        ),
      );

    const result =
      await this.prisma.$transaction(async (tx) => {
        const currentLine =
          await tx.assetOpeningLine.findFirst({
            where: {
              id:
                line.id,
              businessId,
              batchId,
            },
            include: {
              batch: true,
              category: true,
              activatedAsset: true,
            },
          });

        if (!currentLine) {
          throw new NotFoundException(
            "Opening Asset line disappeared before finalization.",
          );
        }

        let physicalAsset =
          currentLine.activatedAsset;

        if (!physicalAsset) {
          await this.assertPhysicalIdentityAvailableTx(
            tx,
            businessId,
            currentLine,
            currentLink.assetNumber,
          );

          physicalAsset =
            await tx.asset.create({
              data: {
                businessId,
                outletId:
                  currentLine.outletId,
                categoryId:
                  currentLine.categoryId,
                currentLocationId:
                  currentLine.locationId,
                assetNumber:
                  currentLink.assetNumber,
                assetTag:
                  currentLine.assetTag,
                name:
                  currentLine.name,
                description:
                  currentLine.description,
                manufacturer:
                  currentLine.manufacturer,
                model:
                  currentLine.model,
                serialNumber:
                  currentLine.serialNumber,
                ownershipType:
                  currentLine.ownershipType,
                lifecycleStatus:
                  AssetLifecycleStatus.ACTIVE,
                condition:
                  currentLine.observedCondition,
                sourceType:
                  AssetSourceType.OPENING_MIGRATION,
                availableForUseDate:
                  currentLink.availableForUseDate,
                activatedAt:
                  new Date(),
                notes:
                  `Activated from opening Asset staging ${currentLine.batch.batchNumber}.`,
                createdById:
                  actor.userId,
              },
            });

          await tx.assetSourceLink.create({
            data: {
              businessId,
              assetId:
                physicalAsset.id,
              sourceModule:
                "ASSETS",
              sourceEntityType:
                "ASSET_OPENING_LINE",
              sourceEntityId:
                currentLine.id,
              sourceLineId:
                currentLine.id,
              sourceKey:
                this.openingSourceKey(
                  currentLine.id,
                ),
              sourceReference:
                currentLine.batch.batchNumber,
            },
          });

          const lineChanged =
            await tx.assetOpeningLine.updateMany({
              where: {
                id:
                  currentLine.id,
                businessId,
                activatedAssetId:
                  null,
                version:
                  currentLine.version,
              },
              data: {
                activatedAssetId:
                  physicalAsset.id,
                version: {
                  increment: 1,
                },
              },
            });
          if (
            lineChanged.count !==
            1
          ) {
            throw new ConflictException(
              "Opening Asset line changed concurrently during activation.",
            );
          }
        }

        const persistedLink =
          await tx.assetOpeningFinancialLink.findUniqueOrThrow({
            where: {
              id:
                currentLink.id,
            },
          });

        if (
          persistedLink.status ===
          AssetOpeningFinancialLinkStatus.ACTIVE
        ) {
          return {
            link:
              currentLink,
            asset:
              physicalAsset,
          };
        }

        if (
          persistedLink.status !==
          AssetOpeningFinancialLinkStatus.PREPARED
        ) {
          throw new ConflictException(
            `Opening Finance link changed to ${persistedLink.status} before finalization completion.`,
          );
        }

        const updatedLink =
          await tx.assetOpeningFinancialLink.update({
            where: {
              id:
                persistedLink.id,
            },
            data: {
              status:
                AssetOpeningFinancialLinkStatus.ACTIVE,
              openSlot:
                null,
              activeSlot:
                "ACTIVE",
              activatedAssetId:
                physicalAsset.id,
              financeFixedAssetId:
                financeAsset.id,
              financeFixedAssetVersion:
                financeAsset.version,
              finalizedAt:
                new Date(),
              finalizedById:
                actor.userId,
              finalizedByName:
                actor.email || null,
              lastError:
                null,
              version: {
                increment: 1,
              },
            },
          });

        const remaining =
          await tx.assetOpeningLine.count({
            where: {
              batchId,
              status:
                AssetOpeningLineStatus.VERIFIED,
              activatedAssetId:
                null,
            },
          });

        if (
          remaining === 0 &&
          currentLine.batch.status ===
            AssetOpeningBatchStatus.VERIFIED
        ) {
          await tx.assetOpeningBatch.updateMany({
            where: {
              id:
                currentLine.batch.id,
              businessId,
              status:
                AssetOpeningBatchStatus.VERIFIED,
              version:
                currentLine.batch.version,
            },
            data: {
              status:
                AssetOpeningBatchStatus.ACTIVATED,
              activatedAt:
                new Date(),
              activatedById:
                actor.userId,
              version: {
                increment: 1,
              },
            },
          });
        }

        await tx.assetAuditEvent.create({
          data: {
            businessId,
            assetId:
              physicalAsset.id,
            entityType:
              "ASSET_OPENING_FINANCE_LINK",
            entityId:
              updatedLink.id,
            eventType:
              "ASSET_OPENING_FINANCE_FINALIZED",
            actorUserId:
              actor.userId,
            reason,
            beforeSnapshot:
              this.linkSnapshot(
                persistedLink,
              ) as Prisma.InputJsonValue,
            afterSnapshot:
              this.linkSnapshot(
                updatedLink,
              ) as Prisma.InputJsonValue,
            sourceModule:
              "ASSETS",
            sourceReference:
              FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
          },
        });

        return {
          link:
            updatedLink,
          asset:
            physicalAsset,
        };
      });

    return {
      contractVersion:
        FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
      integrationStatus:
        "ACTIVE",
      financeFixedAsset:
        financeAsset,
      ...result,
    };
  }

  async cancel(
    businessId: string,
    actor: AssetOpeningActor,
    batchId: string,
    lineId: string,
    dto: AssetOpeningFinanceActionDto,
  ) {
    this.assertFinanceActor(actor);

    const line = await this.requireEligibleOpeningLine(
      businessId,
      batchId,
      lineId,
    );

    await this.assertAssetsEnabled(
      businessId,
      line.batch.outletId || null,
    );

    const reason =
      this.requiredText(
        dto.reason,
        "Opening Finance cancellation reason",
        1000,
      );

    const found =
      await this.prisma.assetOpeningFinancialLink.findFirst({
        where: {
          businessId,
          openingLineId:
            line.id,
          openSlot:
            "OPEN",
        },
        orderBy: {
          attemptNumber:
            "desc",
        },
      });

    if (!found) {
      const active =
        await this.prisma.assetOpeningFinancialLink.findFirst({
          where: {
            businessId,
            openingLineId:
              line.id,
            activeSlot:
              "ACTIVE",
          },
        });
      if (active) {
        throw new ConflictException(
          "Cancel is unavailable after opening Finance finalization. Use governed opening-accounting reversal.",
        );
      }
      throw new NotFoundException(
        "Opening Asset line has no pre-final Finance reconciliation request.",
      );
    }

    if (
      dto.expectedLinkVersion !== undefined &&
      dto.expectedLinkVersion !==
        found.version
    ) {
      throw new ConflictException(
        "Opening Finance link changed concurrently. Refresh and retry.",
      );
    }

    let financeBatchVersion =
      found.financeOpeningBalanceVersion;

    if (
      await this.isFinanceEnabled(
        businessId,
      )
    ) {
      const financeBatch =
        await this.financeOpeningFixedAssets.cancel(
          businessId,
          {
            financeOpeningBalanceBatchId:
              found.financeOpeningBalanceBatchId ||
              undefined,
            financeOpeningBalanceBatchNumber:
              found.financeOpeningBalanceBatchNumber,
            openingLineId:
              line.id,
            requestFingerprint:
              found.requestFingerprint,
            expectedVersion:
              financeBatchVersion ??
              undefined,
            reason,
          },
          this.financeActor(
            actor,
            reason,
          ),
        );

      financeBatchVersion =
        financeBatch?.version ??
        financeBatchVersion;
    } else if (
      found.financeOpeningBalanceBatchId
    ) {
      return {
        contractVersion:
          FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
        integrationStatus:
          "NOT_ENABLED",
        link:
          found,
      };
    }

    const cancelled =
      await this.prisma.assetOpeningFinancialLink.update({
        where: {
          id:
            found.id,
        },
        data: {
          status:
            AssetOpeningFinancialLinkStatus.CANCELLED,
          openSlot:
            null,
          activeSlot:
            null,
          financeOpeningBalanceVersion:
            financeBatchVersion,
          cancelledAt:
            new Date(),
          cancelledById:
            actor.userId,
          cancelledByName:
            actor.email || null,
          cancellationReason:
            reason,
          lastError:
            null,
          version: {
            increment: 1,
          },
        },
      });

    await this.audit({
      businessId,
      assetId:
        line.activatedAssetId,
      entityId:
        cancelled.id,
      eventType:
        "ASSET_OPENING_FINANCE_CANCELLED",
      actor,
      reason,
      beforeSnapshot:
        this.linkSnapshot(
          found,
        ),
      afterSnapshot:
        this.linkSnapshot(
          cancelled,
        ),
    });

    return {
      contractVersion:
        FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
      integrationStatus:
        "CANCELLED",
      link:
        cancelled,
    };
  }

  async reverse(
    businessId: string,
    actor: AssetOpeningActor,
    batchId: string,
    lineId: string,
    dto: AssetOpeningFinanceActionDto,
  ) {
    this.assertFinanceActor(actor);

    const line =
      await this.requireOpeningLine(
        businessId,
        batchId,
        lineId,
      );

    await this.assertAssetsEnabled(
      businessId,
      line.batch.outletId || null,
    );

    if (
      !await this.isFinanceEnabled(
        businessId,
      )
    ) {
      return {
        contractVersion:
          FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
        integrationStatus:
          "NOT_ENABLED",
        link: null,
      };
    }

    const link =
      await this.prisma.assetOpeningFinancialLink.findFirst({
        where: {
          businessId,
          openingLineId:
            line.id,
          activeSlot:
            "ACTIVE",
          status:
            AssetOpeningFinancialLinkStatus.ACTIVE,
        },
      });

    if (!link) {
      const reversed =
        await this.prisma.assetOpeningFinancialLink.findFirst({
          where: {
            businessId,
            openingLineId:
              line.id,
            status:
              AssetOpeningFinancialLinkStatus.REVERSED,
          },
          orderBy: {
            attemptNumber:
              "desc",
          },
        });
      if (reversed) {
        return {
          contractVersion:
            FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
          integrationStatus:
            "REVERSED",
          link:
            reversed,
        };
      }

      throw new NotFoundException(
        "Opening Asset line has no ACTIVE Finance reconciliation link.",
      );
    }

    if (
      dto.expectedLinkVersion !== undefined &&
      dto.expectedLinkVersion !==
        link.version
    ) {
      throw new ConflictException(
        "Opening Finance link changed concurrently. Refresh and retry.",
      );
    }

    if (
      !link.financeFixedAssetId
    ) {
      throw new ConflictException(
        "ACTIVE opening Finance link is missing its Finance fixed-asset reference.",
      );
    }

    const reason =
      this.requiredText(
        dto.reason,
        "Opening Finance reversal reason",
        1000,
      );

    const postingDate =
      this.date(
        dto.postingDate,
        "postingDate",
      );

    const financeAsset =
      await this.financeOpeningFixedAssets.reverse(
        businessId,
        {
          financeFixedAssetId:
            link.financeFixedAssetId,
          openingLineId:
            line.id,
          requestFingerprint:
            link.requestFingerprint,
          postingDate,
          reason,
        },
        this.financeActor(
          actor,
          reason,
        ),
      );

    const reversed =
      await this.prisma.assetOpeningFinancialLink.update({
        where: {
          id:
            link.id,
        },
        data: {
          status:
            AssetOpeningFinancialLinkStatus.REVERSED,
          activeSlot:
            null,
          financeFixedAssetVersion:
            financeAsset.version,
          reversedAt:
            new Date(),
          reversedById:
            actor.userId,
          reversedByName:
            actor.email || null,
          reversalReason:
            reason,
          version: {
            increment: 1,
          },
        },
      });

    await this.audit({
      businessId,
      assetId:
        link.activatedAssetId,
      entityId:
        reversed.id,
      eventType:
        "ASSET_OPENING_FINANCE_REVERSED",
      actor,
      reason,
      beforeSnapshot:
        this.linkSnapshot(
          link,
        ),
      afterSnapshot:
        this.linkSnapshot(
          reversed,
        ),
    });

    return {
      contractVersion:
        FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
      integrationStatus:
        "REVERSED",
      link:
        reversed,
      financeFixedAsset:
        financeAsset,
      physicalAssetPreserved:
        true,
    };
  }

  async activatePhysicalOnly(
    businessId: string,
    actor: AssetOpeningActor,
    batchId: string,
    lineId: string,
    dto: ActivateAssetOpeningPhysicalOnlyDto,
  ) {
    const line = await this.requireEligibleOpeningLine(
      businessId,
      batchId,
      lineId,
    );

    await this.assertAssetsEnabled(
      businessId,
      line.batch.outletId || null,
    );

    if (
      await this.isFinanceEnabled(
        businessId,
      )
    ) {
      throw new ConflictException(
        "Finance is enabled. Use ASSET-I9 Finance reconciliation instead of bypassing accounting with physical-only activation.",
      );
    }

    if (
      dto.expectedLineVersion !== undefined &&
      dto.expectedLineVersion !== line.version
    ) {
      throw new ConflictException(
        "Opening Asset line changed concurrently. Refresh and retry.",
      );
    }

    if (line.activatedAsset) {
      return {
        contractVersion:
          FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
        integrationStatus:
          "NOT_ENABLED",
        physicalOnly:
          true,
        asset:
          line.activatedAsset,
      };
    }

    const assetNumber =
      this.requiredText(
        dto.assetNumber,
        "Asset number",
        80,
      ).toUpperCase();

    const availableForUseDate =
      this.date(
        dto.availableForUseDate,
        "availableForUseDate",
      );

    await this.assertPhysicalIdentityAvailable(
      businessId,
      line,
      assetNumber,
    );

    const asset =
      await this.prisma.$transaction(async (tx) => {
        const current =
          await tx.assetOpeningLine.findFirst({
            where: {
              id:
                line.id,
              businessId,
              batchId,
            },
            include: {
              batch: true,
              activatedAsset: true,
            },
          });

        if (!current) {
          throw new NotFoundException(
            "Opening Asset line not found.",
          );
        }

        if (current.activatedAsset) {
          return current.activatedAsset;
        }

        const created =
          await tx.asset.create({
            data: {
              businessId,
              outletId:
                current.outletId,
              categoryId:
                current.categoryId,
              currentLocationId:
                current.locationId,
              assetNumber,
              assetTag:
                current.assetTag,
              name:
                current.name,
              description:
                current.description,
              manufacturer:
                current.manufacturer,
              model:
                current.model,
              serialNumber:
                current.serialNumber,
              ownershipType:
                current.ownershipType,
              lifecycleStatus:
                AssetLifecycleStatus.ACTIVE,
              condition:
                current.observedCondition,
              sourceType:
                AssetSourceType.OPENING_MIGRATION,
              availableForUseDate,
              activatedAt:
                new Date(),
              notes:
                `Physical-only activation from opening Asset staging ${current.batch.batchNumber}; Finance was not enabled.`,
              createdById:
                actor.userId,
            },
          });

        await tx.assetSourceLink.create({
          data: {
            businessId,
            assetId:
              created.id,
            sourceModule:
              "ASSETS",
            sourceEntityType:
              "ASSET_OPENING_LINE",
            sourceEntityId:
              current.id,
            sourceLineId:
              current.id,
            sourceKey:
              this.openingSourceKey(
                current.id,
              ),
            sourceReference:
              current.batch.batchNumber,
          },
        });

        const changed =
          await tx.assetOpeningLine.updateMany({
            where: {
              id:
                current.id,
              businessId,
              activatedAssetId:
                null,
              version:
                current.version,
            },
            data: {
              activatedAssetId:
                created.id,
              version: {
                increment: 1,
              },
            },
          });
        if (changed.count !== 1) {
          throw new ConflictException(
            "Opening Asset line changed concurrently during physical-only activation.",
          );
        }

        const remaining =
          await tx.assetOpeningLine.count({
            where: {
              batchId,
              status:
                AssetOpeningLineStatus.VERIFIED,
              activatedAssetId:
                null,
            },
          });

        if (
          remaining === 0 &&
          current.batch.status ===
            AssetOpeningBatchStatus.VERIFIED
        ) {
          await tx.assetOpeningBatch.updateMany({
            where: {
              id:
                current.batch.id,
              businessId,
              status:
                AssetOpeningBatchStatus.VERIFIED,
              version:
                current.batch.version,
            },
            data: {
              status:
                AssetOpeningBatchStatus.ACTIVATED,
              activatedAt:
                new Date(),
              activatedById:
                actor.userId,
              version: {
                increment: 1,
              },
            },
          });
        }

        await tx.assetAuditEvent.create({
          data: {
            businessId,
            assetId:
              created.id,
            entityType:
              "ASSET_OPENING_LINE",
            entityId:
              current.id,
            eventType:
              "ASSET_OPENING_PHYSICAL_ONLY_ACTIVATED",
            actorUserId:
              actor.userId,
            reason:
              dto.reason,
            afterSnapshot: {
              assetId:
                created.id,
              assetNumber:
                created.assetNumber,
              financeIntegration:
                "NOT_ENABLED",
            } as Prisma.InputJsonValue,
            sourceModule:
              "ASSETS",
            sourceReference:
              FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
          },
        });

        return created;
      });

    return {
      contractVersion:
        FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
      integrationStatus:
        "NOT_ENABLED",
      physicalOnly:
        true,
      asset,
    };
  }

  private async prepareExistingRequested(
    businessId: string,
    actor: AssetOpeningActor,
    line: any,
    link: any,
  ) {
    try {
      const prepared =
        await this.financeOpeningFixedAssets.prepare(
          businessId,
          this.financeInput(
            line,
            link,
          ),
          this.financeActor(
            actor,
            `Prepare opening Finance reconciliation for ${link.assetNumber}`,
          ),
        );

      const updated =
        await this.prisma.assetOpeningFinancialLink.update({
          where: {
            id:
              link.id,
          },
          data: {
            status:
              AssetOpeningFinancialLinkStatus.PREPARED,
            financeOpeningBalanceBatchId:
              prepared.batch.id,
            financeOpeningBalanceVersion:
              prepared.batch.version,
            preparedAt:
              new Date(),
            lastError:
              null,
            version: {
              increment: 1,
            },
          },
        });

      await this.audit({
        businessId,
        assetId:
          line.activatedAssetId,
        entityId:
          updated.id,
        eventType:
          prepared.recovered
            ? "ASSET_OPENING_FINANCE_PREPARED_RECOVERED"
            : "ASSET_OPENING_FINANCE_PREPARED",
        actor,
        afterSnapshot:
          this.linkSnapshot(
            updated,
          ),
      });

      return {
        contractVersion:
          FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
        integrationStatus:
          "PREPARED",
        link:
          updated,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      await this.prisma.assetOpeningFinancialLink.updateMany({
        where: {
          id:
            link.id,
          status:
            AssetOpeningFinancialLinkStatus.REQUESTED,
        },
        data: {
          lastError:
            message.slice(
              0,
              2000,
            ),
          version: {
            increment: 1,
          },
        },
      });

      throw error;
    }
  }

  private financeInput(
    line: any,
    link: any,
  ): FinanceOpeningFixedAssetPrepareInput & {
    financeOpeningBalanceBatchId: string;
  } {
    return {
      openingLineId:
        line.id,
      requestFingerprint:
        link.requestFingerprint,
      batchNumber:
        link.financeOpeningBalanceBatchNumber,
      financeOpeningBalanceBatchId:
        link.financeOpeningBalanceBatchId,
      assetCode:
        link.financeAssetCode,
      name:
        line.name,
      category:
        line.category?.name,
      description:
        line.description || undefined,
      fiscalYearId:
        link.fiscalYearId,
      accountingPeriodId:
        link.accountingPeriodId,
      cutoverDate:
        link.cutoverDate,
      acquisitionDate:
        link.acquisitionDate,
      depreciationResumeDate:
        link.depreciationResumeDate,
      acquisitionCost:
        link.acquisitionCost,
      openingAccumulatedDepreciation:
        link.openingAccumulatedDepreciation,
      residualValue:
        link.residualValue,
      depreciationMethod:
        link.depreciationMethod,
      remainingUsefulLifeMonths:
        link.remainingUsefulLifeMonths,
      annualRatePercent:
        link.annualRatePercent,
    };
  }

  private normalizePrepareInput(
    line: any,
    dto: PrepareAssetOpeningFinanceDto,
  ) {
    const assetNumber =
      this.requiredText(
        dto.assetNumber,
        "Asset number",
        80,
      ).toUpperCase();

    const availableForUseDate =
      this.date(
        dto.availableForUseDate,
        "availableForUseDate",
      );
    const cutoverDate =
      this.date(
        dto.cutoverDate,
        "cutoverDate",
      );
    const acquisitionDate =
      this.date(
        dto.acquisitionDate,
        "acquisitionDate",
      );
    const depreciationResumeDate =
      this.date(
        dto.depreciationResumeDate,
        "depreciationResumeDate",
      );

    if (
      acquisitionDate >
      availableForUseDate
    ) {
      throw new BadRequestException(
        "Historical acquisition date cannot be after physical available-for-use date.",
      );
    }
    if (
      availableForUseDate >
      cutoverDate
    ) {
      throw new BadRequestException(
        "Opening physical available-for-use date cannot be after the Finance opening cutover date.",
      );
    }
    if (
      depreciationResumeDate <
      cutoverDate
    ) {
      throw new BadRequestException(
        "Opening depreciation resume date cannot be before the Finance opening cutover date.",
      );
    }

    const acquisitionCost =
      this.money(
        dto.acquisitionCost,
        "acquisitionCost",
      );
    const openingAccumulatedDepreciation =
      this.money(
        dto.openingAccumulatedDepreciation,
        "openingAccumulatedDepreciation",
      );
    const residualValue =
      this.money(
        dto.residualValue ??
          "0",
        "residualValue",
      );

    if (
      !acquisitionCost.greaterThan(
        0,
      )
    ) {
      throw new BadRequestException(
        "Historical acquisition cost must be greater than zero.",
      );
    }
    if (
      openingAccumulatedDepreciation.lessThan(
        0,
      )
    ) {
      throw new BadRequestException(
        "Opening accumulated depreciation cannot be negative.",
      );
    }
    if (
      residualValue.lessThan(0) ||
      residualValue.greaterThan(
        acquisitionCost,
      )
    ) {
      throw new BadRequestException(
        "Residual value must be between zero and historical acquisition cost.",
      );
    }
    if (
      openingAccumulatedDepreciation.greaterThan(
        acquisitionCost.minus(
          residualValue,
        ),
      )
    ) {
      throw new BadRequestException(
        "Opening accumulated depreciation cannot reduce carrying amount below residual value.",
      );
    }

    let annualRatePercent:
      Prisma.Decimal | null = null;

    if (
      dto.depreciationMethod ===
      FinanceFixedAssetDepreciationMethod.DECLINING_BALANCE
    ) {
      annualRatePercent =
        this.decimal(
          dto.annualRatePercent,
          "annualRatePercent",
        ).toDecimalPlaces(4);

      if (
        !annualRatePercent.greaterThan(
          0,
        ) ||
        annualRatePercent.greaterThan(
          100,
        )
      ) {
        throw new BadRequestException(
          "Declining-balance annual rate must be greater than 0 and no more than 100 percent.",
        );
      }
    }

    return {
      assetNumber,
      availableForUseDate,
      fiscalYearId:
        this.requiredText(
          dto.fiscalYearId,
          "fiscalYearId",
          120,
        ),
      accountingPeriodId:
        this.requiredText(
          dto.accountingPeriodId,
          "accountingPeriodId",
          120,
        ),
      cutoverDate,
      acquisitionDate,
      depreciationResumeDate,
      acquisitionCost,
      openingAccumulatedDepreciation,
      residualValue,
      depreciationMethod:
        dto.depreciationMethod,
      remainingUsefulLifeMonths:
        dto.remainingUsefulLifeMonths,
      annualRatePercent,
    };
  }

  private async requireEligibleOpeningLine(
    businessId: string,
    batchId: string,
    lineId: string,
  ) {
    const line =
      await this.requireOpeningLine(
        businessId,
        batchId,
        lineId,
      );

    if (
      line.status !==
      AssetOpeningLineStatus.VERIFIED
    ) {
      throw new ConflictException(
        "Only a physically VERIFIED opening Asset line can be activated/reconciled.",
      );
    }
    if (
      line.batch.status !==
        AssetOpeningBatchStatus.VERIFIED &&
      line.batch.status !==
        AssetOpeningBatchStatus.ACTIVATED
    ) {
      throw new ConflictException(
        `Opening Asset batch must be VERIFIED or ACTIVATED before final opening processing; current status=${line.batch.status}.`,
      );
    }

    return line;
  }

  private async requireOpeningLine(
    businessId: string,
    batchId: string,
    lineId: string,
  ) {
    const line =
      await this.prisma.assetOpeningLine.findFirst({
        where: {
          id:
            lineId,
          batchId,
          businessId,
        },
        include: {
          batch: true,
          category: true,
          activatedAsset: true,
        },
      });

    if (!line) {
      throw new NotFoundException(
        "Opening Asset line not found.",
      );
    }

    return line;
  }

  private async requireOpeningBatch(
    businessId: string,
    batchId: string,
  ) {
    const batch =
      await this.prisma.assetOpeningBatch.findFirst({
        where: {
          id:
            batchId,
          businessId,
        },
      });

    if (!batch) {
      throw new NotFoundException(
        "Opening Asset batch not found.",
      );
    }

    return batch;
  }

  private async assertPhysicalIdentityAvailable(
    businessId: string,
    line: any,
    assetNumber: string,
  ) {
    return this.assertPhysicalIdentityAvailableTx(
      this.prisma,
      businessId,
      line,
      assetNumber,
    );
  }

  private async assertPhysicalIdentityAvailableTx(
    db: any,
    businessId: string,
    line: any,
    assetNumber: string,
  ) {
    const duplicateNumber =
      await db.asset.findFirst({
        where: {
          businessId,
          assetNumber,
          ...(line.activatedAssetId
            ? {
                id: {
                  not:
                    line.activatedAssetId,
                },
              }
            : {}),
        },
        select: {
          id: true,
        },
      });

    if (duplicateNumber) {
      throw new ConflictException(
        `Asset number ${assetNumber} already exists.`,
      );
    }

    if (line.assetTag) {
      const duplicateTag =
        await db.asset.findFirst({
          where: {
            businessId,
            assetTag:
              line.assetTag,
            ...(line.activatedAssetId
              ? {
                  id: {
                    not:
                      line.activatedAssetId,
                  },
                }
              : {}),
          },
          select: {
            id: true,
          },
        });

      if (duplicateTag) {
        throw new ConflictException(
          `Asset tag ${line.assetTag} already exists.`,
        );
      }
    }
  }

  private async assertAssetsEnabled(
    businessId: string,
    outletId: string | null,
  ) {
    const setting =
      await this.prisma.businessModuleSetting.findUnique({
        where: {
          businessId_moduleKey: {
            businessId,
            moduleKey:
              PlatformModuleKey.ASSETS,
          },
        },
        select: {
          isEnabled: true,
        },
      });

    if (!setting?.isEnabled) {
      throw new ForbiddenException(
        "Assets module is not enabled for this business.",
      );
    }

    if (outletId) {
      const outlet =
        await this.prisma.outletModuleSetting.findUnique({
          where: {
            outletId_moduleKey: {
              outletId,
              moduleKey:
                PlatformModuleKey.ASSETS,
            },
          },
          select: {
            businessId: true,
            isEnabled: true,
          },
        });

      if (
        outlet &&
        (
          outlet.businessId !==
            businessId ||
          !outlet.isEnabled
        )
      ) {
        throw new ForbiddenException(
          "Assets module is not enabled for this outlet.",
        );
      }
    }
  }

  private async isFinanceEnabled(
    businessId: string,
  ) {
    const setting =
      await this.prisma.businessModuleSetting.findUnique({
        where: {
          businessId_moduleKey: {
            businessId,
            moduleKey:
              PlatformModuleKey.FINANCE_CORE,
          },
        },
        select: {
          isEnabled: true,
        },
      });

    return setting?.isEnabled ===
      true;
  }

  private assertFinanceActor(
    actor: AssetOpeningActor,
  ) {
    const role =
      String(
        actor.role || "",
      ).toUpperCase();

    if (
      ![
        "OWNER",
        "MANAGER",
        "ACCOUNTANT",
      ].includes(role)
    ) {
      throw new ForbiddenException(
        "Opening Asset Finance authority requires OWNER, MANAGER, or ACCOUNTANT role.",
      );
    }
  }

  private financeActor(
    actor: AssetOpeningActor,
    reason?: string,
  ) {
    return {
      actorUserId:
        actor.userId,
      actorName:
        actor.email ||
        undefined,
      actorRole:
        actor.role ||
        undefined,
      reason:
        reason ||
        undefined,
    };
  }

  private financeOpeningBatchNumber(
    lineId: string,
    attemptNumber: number,
  ) {
    return (
      `A9-${lineId
        .replace(/[^A-Za-z0-9]+/g, "")
        .slice(-14)
        .toUpperCase()}-R${attemptNumber}`
    ).slice(0, 80);
  }

  private financeAssetCode(
    assetNumber: string,
    lineId: string,
    attemptNumber: number,
  ) {
    const normalized =
      assetNumber
        .toUpperCase()
        .replace(
          /[^A-Z0-9._-]+/g,
          "-",
        )
        .replace(
          /^-+|-+$/g,
          "",
        );

    const suffix =
      `-O${attemptNumber}-${lineId
        .replace(/[^A-Za-z0-9]+/g, "")
        .slice(-6)
        .toUpperCase()}`;

    const prefix =
      "SZ-";

    return (
      prefix +
      normalized.slice(
        0,
        Math.max(
          1,
          60 -
          prefix.length -
          suffix.length,
        ),
      ) +
      suffix
    ).slice(0, 60);
  }

  private openingSourceKey(
    lineId: string,
  ) {
    return (
      `ASSET-I9:OPENING_LINE:${lineId}`
    ).slice(0, 180);
  }

  private requestFingerprint(
    payload: unknown,
  ) {
    return createHash(
      "sha256",
    )
      .update(
        JSON.stringify(
          payload,
        ),
      )
      .digest(
        "hex",
      );
  }

  private linkSnapshot(
    link: any,
  ) {
    return {
      id:
        link.id,
      openingLineId:
        link.openingLineId,
      attemptNumber:
        link.attemptNumber,
      status:
        link.status,
      financeOpeningBalanceBatchId:
        link.financeOpeningBalanceBatchId,
      financeOpeningBalanceBatchNumber:
        link.financeOpeningBalanceBatchNumber,
      financeFixedAssetId:
        link.financeFixedAssetId,
      activatedAssetId:
        link.activatedAssetId,
      assetNumber:
        link.assetNumber,
      acquisitionCost:
        link.acquisitionCost?.toString?.() ??
        String(
          link.acquisitionCost,
        ),
      openingAccumulatedDepreciation:
        link.openingAccumulatedDepreciation?.toString?.() ??
        String(
          link.openingAccumulatedDepreciation,
        ),
      residualValue:
        link.residualValue?.toString?.() ??
        String(
          link.residualValue,
        ),
      requestFingerprint:
        link.requestFingerprint,
      version:
        link.version,
    };
  }

  private async audit(
    input: {
      businessId: string;
      assetId?: string | null;
      entityId: string;
      eventType: string;
      actor: AssetOpeningActor;
      reason?: string | null;
      beforeSnapshot?: unknown;
      afterSnapshot?: unknown;
    },
  ) {
    await this.prisma.assetAuditEvent.create({
      data: {
        businessId:
          input.businessId,
        assetId:
          input.assetId ||
          null,
        entityType:
          "ASSET_OPENING_FINANCE_LINK",
        entityId:
          input.entityId,
        eventType:
          input.eventType,
        actorUserId:
          input.actor.userId,
        reason:
          input.reason ||
          null,
        beforeSnapshot:
          input.beforeSnapshot == null
            ? undefined
            : input.beforeSnapshot as
              Prisma.InputJsonValue,
        afterSnapshot:
          input.afterSnapshot == null
            ? undefined
            : input.afterSnapshot as
              Prisma.InputJsonValue,
        sourceModule:
          "ASSETS",
        sourceReference:
          FINANCE_REGISTER_OPENING_FIXED_ASSET_V1,
      },
    });
  }

  private requiredText(
    value: unknown,
    label: string,
    max: number,
  ) {
    const text =
      String(
        value ?? "",
      ).trim();

    if (!text) {
      throw new BadRequestException(
        `${label} is required.`,
      );
    }
    if (
      text.length >
      max
    ) {
      throw new BadRequestException(
        `${label} is too long.`,
      );
    }
    return text;
  }

  private optionalText(
    value: unknown,
    max: number,
  ) {
    const text =
      String(
        value ?? "",
      )
        .trim()
        .slice(
          0,
          max,
        );

    return text ||
      null;
  }

  private date(
    value: unknown,
    label: string,
  ) {
    const date =
      new Date(
        String(
          value ?? "",
        ),
      );

    if (
      Number.isNaN(
        date.getTime(),
      )
    ) {
      throw new BadRequestException(
        `${label} is invalid.`,
      );
    }
    return date;
  }

  private decimal(
    value: unknown,
    label: string,
  ) {
    try {
      const decimal =
        new Prisma.Decimal(
          String(
            value ?? "",
          ),
        );
      if (
        !decimal.isFinite()
      ) {
        throw new Error(
          "not finite",
        );
      }
      return decimal;
    } catch {
      throw new BadRequestException(
        `${label} must be a valid number.`,
      );
    }
  }

  private money(
    value: unknown,
    label: string,
  ) {
    return this.decimal(
      value,
      label,
    ).toDecimalPlaces(2);
  }
}
