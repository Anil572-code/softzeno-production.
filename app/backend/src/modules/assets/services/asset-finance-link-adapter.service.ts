import { createHash } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AssetFinancialLinkStatus,
  AssetLifecycleStatus,
  AssetOwnershipType,
  FinanceFixedAssetDepreciationMethod,
  FinanceFixedAssetStatus,
  PlatformModuleKey,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { FinanceFixedAssetAuthorityService } from '../../finance/services/finance-fixed-asset-authority.service';
import {
  AssetFinanceLinkActionDto,
  CreateAssetFinanceLinkDto,
} from '../dto/assets.dto';

export const ASSET_FINANCE_LINK_CONTRACT_V1 =
  'FINANCE_LINK_PHYSICAL_ASSET_TO_FIXED_ASSET_V1' as const;

type AssetFinanceActor = {
  userId: string;
  email?: string | null;
  role?: string | null;
};

@Injectable()
export class AssetFinanceLinkAdapterService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly financeFixedAssets: FinanceFixedAssetAuthorityService,
  ) {}

  async status(
    businessId: string,
    assetId: string,
  ) {
    const asset = await this.requireAsset(
      businessId,
      assetId,
    );

    await this.assertAssetsEnabled(
      businessId,
      asset.outletId || null,
    );

    const financeEnabled =
      await this.isFinanceEnabled(
        businessId,
      );

    const links =
      await this.prisma.assetFinancialLink.findMany({
        where: {
          businessId,
          assetId,
        },
        orderBy: {
          attemptNumber: 'desc',
        },
        take: 50,
      });

    const current =
      links.find(
        (row) =>
          row.status ===
            AssetFinancialLinkStatus.ACTIVE_LINKED ||
          row.openSlot === 'OPEN',
      ) || null;

    return {
      contractVersion:
        ASSET_FINANCE_LINK_CONTRACT_V1,
      integrationStatus:
        !financeEnabled
          ? 'NOT_ENABLED'
          : current
            ? current.status
            : 'NOT_LINKED',
      financeEnabled,
      current,
      history: links,
    };
  }

  async sourceLines(
    businessId: string,
    assetId: string,
    search?: unknown,
  ) {
    const asset = await this.requireAsset(
      businessId,
      assetId,
    );

    await this.assertAssetsEnabled(
      businessId,
      asset.outletId || null,
    );

    if (
      !await this.isFinanceEnabled(
        businessId,
      )
    ) {
      return {
        contractVersion:
          ASSET_FINANCE_LINK_CONTRACT_V1,
        integrationStatus:
          'NOT_ENABLED',
        items: [],
      };
    }

    const items =
      await this.financeFixedAssets.sourceLines(
        businessId,
        search,
      );

    return {
      contractVersion:
        ASSET_FINANCE_LINK_CONTRACT_V1,
      integrationStatus:
        'ENABLED',
      items,
    };
  }

  async createDraftLink(
    businessId: string,
    actor: AssetFinanceActor,
    assetId: string,
    dto: CreateAssetFinanceLinkDto,
  ) {
    this.assertFinanceActor(actor);

    const asset = await this.requireAsset(
      businessId,
      assetId,
    );

    await this.assertAssetsEnabled(
      businessId,
      asset.outletId || null,
    );

    if (
      !await this.isFinanceEnabled(
        businessId,
      )
    ) {
      return {
        contractVersion:
          ASSET_FINANCE_LINK_CONTRACT_V1,
        integrationStatus:
          'NOT_ENABLED',
        link: null,
      };
    }

    if (
      asset.ownershipType !==
      AssetOwnershipType.OWNED
    ) {
      throw new ConflictException(
        'Normal Finance fixed-asset linking is available only for OWNED physical Assets. Leased/rented Assets require their dedicated accounting treatment.',
      );
    }

    const financeLinkLifecycleEligible =
      asset.lifecycleStatus ===
        AssetLifecycleStatus.AVAILABLE_FOR_USE ||
      asset.lifecycleStatus ===
        AssetLifecycleStatus.ACTIVE ||
      asset.lifecycleStatus ===
        AssetLifecycleStatus.INACTIVE;

    if (
      !asset.availableForUseDate ||
      !financeLinkLifecycleEligible
    ) {
      throw new ConflictException(
        'Physical Asset must have an authoritative availableForUseDate before normal Finance fixed-asset linking.',
      );
    }

    if (
      dto.expectedAssetVersion !== undefined &&
      dto.expectedAssetVersion !== asset.version
    ) {
      throw new ConflictException(
        'Physical Asset changed concurrently. Refresh and retry.',
      );
    }

    const sourceJournalLineId =
      this.requiredText(
        dto.sourceJournalLineId,
        'sourceJournalLineId',
        120,
      );

    const acquisitionDate =
      this.date(
        dto.acquisitionDate,
        'acquisitionDate',
      );

    const acquisitionCost =
      this.money(
        dto.acquisitionCost,
        'acquisitionCost',
      );

    const residualValue =
      this.money(
        dto.residualValue ?? '0',
        'residualValue',
      );

    if (!acquisitionCost.greaterThan(0)) {
      throw new BadRequestException(
        'Acquisition cost must be greater than zero.',
      );
    }

    if (
      residualValue.lessThan(0) ||
      residualValue.greaterThan(
        acquisitionCost,
      )
    ) {
      throw new BadRequestException(
        'Residual value must be between zero and acquisition cost.',
      );
    }

    if (
      dto.depreciationMethod ===
        FinanceFixedAssetDepreciationMethod.DECLINING_BALANCE
    ) {
      const rate =
        this.decimal(
          dto.annualRatePercent,
          'annualRatePercent',
        );

      if (
        !rate.greaterThan(0) ||
        rate.greaterThan(100)
      ) {
        throw new BadRequestException(
          'Declining-balance annual rate must be greater than 0 and no more than 100 percent.',
        );
      }
    }

    const depreciationStartDate =
      new Date(
        asset.availableForUseDate,
      );

    const fingerprint =
      this.requestFingerprint({
        businessId,
        assetId: asset.id,
        sourceJournalLineId,
        acquisitionDate:
          acquisitionDate.toISOString(),
        depreciationStartDate:
          depreciationStartDate.toISOString(),
        acquisitionCost:
          acquisitionCost.toFixed(2),
        residualValue:
          residualValue.toFixed(2),
        depreciationMethod:
          dto.depreciationMethod,
        usefulLifeMonths:
          dto.usefulLifeMonths,
        annualRatePercent:
          dto.annualRatePercent
            ? this.decimal(
                dto.annualRatePercent,
                'annualRatePercent',
              ).toFixed(4)
            : null,
      });

    const active =
      await this.prisma.assetFinancialLink.findFirst({
        where: {
          businessId,
          assetId: asset.id,
          activeSlot: 'ACTIVE',
          status:
            AssetFinancialLinkStatus.ACTIVE_LINKED,
        },
      });

    if (active) {
      throw new ConflictException(
        'Physical Asset already has an ACTIVE Finance fixed-asset link.',
      );
    }

    const existingOpenLink =
      await this.prisma.assetFinancialLink.findFirst({
        where: {
          businessId,
          assetId: asset.id,
          openSlot: 'OPEN',
        },
      });

    if (existingOpenLink) {
      if (
        existingOpenLink.requestFingerprint !==
        fingerprint
      ) {
        throw new ConflictException(
          'Physical Asset already has an open Finance-link request with different accounting inputs. Cancel that pre-final request before creating another.',
        );
      }

      if (
        existingOpenLink.status ===
        AssetFinancialLinkStatus.DRAFT_LINKED
      ) {
        return {
          contractVersion:
            ASSET_FINANCE_LINK_CONTRACT_V1,
          integrationStatus:
            'DRAFT_LINKED',
          link: existingOpenLink,
        };
      }

      const recoveredOpenLink =
        await this.recoverOrCreateFinanceDraft(
          businessId,
          actor,
          asset,
          existingOpenLink,
        );

      return {
        contractVersion:
          ASSET_FINANCE_LINK_CONTRACT_V1,
        integrationStatus:
          recoveredOpenLink.status,
        link: recoveredOpenLink,
      };
    }

    const latest =
      await this.prisma.assetFinancialLink.findFirst({
        where: {
          businessId,
          assetId: asset.id,
        },
        orderBy: {
          attemptNumber: 'desc',
        },
        select: {
          attemptNumber: true,
        },
      });

    const attemptNumber =
      (latest?.attemptNumber ?? 0) + 1;

    const financeAssetCode =
      this.financeAssetCode(
        asset.assetNumber,
        asset.id,
        attemptNumber,
      );

    const createdLink =
      await this.prisma.assetFinancialLink.create({
        data: {
          businessId,
          assetId: asset.id,
          contractVersion:
            ASSET_FINANCE_LINK_CONTRACT_V1,
          attemptNumber,
          status:
            AssetFinancialLinkStatus.REQUESTED,
          openSlot: 'OPEN',
          financeAssetCode,
          sourceJournalLineId,
          acquisitionDate,
          depreciationStartDate,
          acquisitionCost,
          residualValue,
          depreciationMethod:
            dto.depreciationMethod,
          usefulLifeMonths:
            dto.usefulLifeMonths,
          annualRatePercent:
            dto.annualRatePercent
              ? this.decimal(
                  dto.annualRatePercent,
                  'annualRatePercent',
                ).toDecimalPlaces(4)
              : null,
          requestFingerprint:
            fingerprint,
          requestedById:
            actor.userId,
          requestedByName:
            actor.email || null,
        },
      });

    await this.audit({
      businessId,
      assetId: asset.id,
      entityId: createdLink.id,
      eventType:
        'ASSET_FINANCE_LINK_REQUESTED',
      actor,
      reason:
        this.optionalText(
          dto.reason,
          1000,
        ),
      afterSnapshot:
        this.linkSnapshot(createdLink),
    });

    try {
      const linked =
        await this.recoverOrCreateFinanceDraft(
          businessId,
          actor,
          asset,
          createdLink,
        );

      return {
        contractVersion:
          ASSET_FINANCE_LINK_CONTRACT_V1,
        integrationStatus:
          linked.status,
        link: linked,
      };
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      const failed =
        await this.prisma.assetFinancialLink.update({
          where: {
            id: createdLink.id,
          },
          data: {
            status:
              AssetFinancialLinkStatus.FAILED,
            openSlot: null,
            lastError:
              message.slice(0, 2000),
            version: {
              increment: 1,
            },
          },
        });

      await this.audit({
        businessId,
        assetId: asset.id,
        entityId: failed.id,
        eventType:
          'ASSET_FINANCE_LINK_FAILED',
        actor,
        reason: message.slice(0, 1000),
        beforeSnapshot:
          this.linkSnapshot(createdLink),
        afterSnapshot:
          this.linkSnapshot(failed),
      });

      throw error;
    }
  }

  async activate(
    businessId: string,
    actor: AssetFinanceActor,
    assetId: string,
    dto: AssetFinanceLinkActionDto,
  ) {
    this.assertFinanceActor(actor);

    const asset = await this.requireAsset(
      businessId,
      assetId,
    );

    await this.assertAssetsEnabled(
      businessId,
      asset.outletId || null,
    );

    if (
      !await this.isFinanceEnabled(
        businessId,
      )
    ) {
      return {
        contractVersion:
          ASSET_FINANCE_LINK_CONTRACT_V1,
        integrationStatus:
          'NOT_ENABLED',
        link: null,
      };
    }

    const foundLink =
      await this.prisma.assetFinancialLink.findFirst({
        where: {
          businessId,
          assetId: asset.id,
          OR: [
            {
              activeSlot: 'ACTIVE',
            },
            {
              openSlot: 'OPEN',
            },
          ],
        },
        orderBy: {
          attemptNumber: 'desc',
        },
      });

    if (!foundLink) {
      throw new NotFoundException(
        'Physical Asset has no current Finance-link request.',
      );
    }

    let currentLink = foundLink;

    if (
      dto.expectedLinkVersion !== undefined &&
      dto.expectedLinkVersion !==
        currentLink.version
    ) {
      throw new ConflictException(
        'Asset Finance link changed concurrently. Refresh and retry.',
      );
    }

    if (
      currentLink.status ===
      AssetFinancialLinkStatus.ACTIVE_LINKED
    ) {
      return {
        contractVersion:
          ASSET_FINANCE_LINK_CONTRACT_V1,
        integrationStatus:
          'ACTIVE_LINKED',
        currentLink,
      };
    }

    if (
      currentLink.status ===
      AssetFinancialLinkStatus.REQUESTED
    ) {
      currentLink =
        await this.recoverOrCreateFinanceDraft(
          businessId,
          actor,
          asset,
          currentLink,
        );
    }

    if (
      currentLink.status !==
        AssetFinancialLinkStatus.DRAFT_LINKED ||
      !currentLink.financeFixedAssetId ||
      currentLink.financeVersion == null
    ) {
      throw new ConflictException(
        'Only a DRAFT_LINKED Finance link can be activated.',
      );
    }

    const reason =
      this.requiredText(
        dto.reason,
        'Activation reason',
        1000,
      );

    const financeAsset =
      await this.financeFixedAssets.activate(
        businessId,
        currentLink.financeFixedAssetId,
        {
          expectedVersion:
            currentLink.financeVersion,
          reason,
        },
        this.financeActor(
          actor,
          reason,
        ),
      );

    const updated =
      await this.prisma.assetFinancialLink.update({
        where: {
          id: currentLink.id,
        },
        data: {
          status:
            AssetFinancialLinkStatus.ACTIVE_LINKED,
          openSlot: null,
          activeSlot: 'ACTIVE',
          financeVersion:
            financeAsset.version,
          activatedAt:
            financeAsset.activatedAt ||
            new Date(),
          activatedById:
            actor.userId,
          activatedByName:
            actor.email || null,
          lastError: null,
          version: {
            increment: 1,
          },
        },
      });

    await this.audit({
      businessId,
      assetId: asset.id,
      entityId: updated.id,
      eventType:
        'ASSET_FINANCE_LINK_ACTIVATED',
      actor,
      reason,
      beforeSnapshot:
        this.linkSnapshot(currentLink),
      afterSnapshot:
        this.linkSnapshot(updated),
    });

    return {
      contractVersion:
        ASSET_FINANCE_LINK_CONTRACT_V1,
      integrationStatus:
        'ACTIVE_LINKED',
      link: updated,
    };
  }

  async cancel(
    businessId: string,
    actor: AssetFinanceActor,
    assetId: string,
    dto: AssetFinanceLinkActionDto,
  ) {
    this.assertFinanceActor(actor);

    const asset = await this.requireAsset(
      businessId,
      assetId,
    );

    await this.assertAssetsEnabled(
      businessId,
      asset.outletId || null,
    );

    const reason =
      this.requiredText(
        dto.reason,
        'Cancellation reason',
        1000,
      );

    const foundOpenLink =
      await this.prisma.assetFinancialLink.findFirst({
        where: {
          businessId,
          assetId: asset.id,
          openSlot: 'OPEN',
        },
        orderBy: {
          attemptNumber: 'desc',
        },
      });

    if (!foundOpenLink) {
      const active =
        await this.prisma.assetFinancialLink.findFirst({
          where: {
            businessId,
            assetId: asset.id,
            activeSlot: 'ACTIVE',
            status:
              AssetFinancialLinkStatus.ACTIVE_LINKED,
          },
        });

      if (active) {
        throw new ConflictException(
          'Cancel is unavailable after Finance fixed-asset activation. Use governed Finance correction/reversal/disposal where applicable.',
        );
      }

      throw new NotFoundException(
        'Physical Asset has no open Finance-link request.',
      );
    }

    let currentLink = foundOpenLink;

    if (
      dto.expectedLinkVersion !== undefined &&
      dto.expectedLinkVersion !==
        currentLink.version
    ) {
      throw new ConflictException(
        'Asset Finance link changed concurrently. Refresh and retry.',
      );
    }

    if (
      !await this.isFinanceEnabled(
        businessId,
      )
    ) {
      if (
        currentLink.status ===
          AssetFinancialLinkStatus.REQUESTED &&
        !currentLink.financeFixedAssetId
      ) {
        const cancelled =
          await this.cancelLocalOnly(
            currentLink,
            actor,
            reason,
          );

        return {
          contractVersion:
            ASSET_FINANCE_LINK_CONTRACT_V1,
          integrationStatus:
            'CANCELLED',
          link: cancelled,
        };
      }

      return {
        contractVersion:
          ASSET_FINANCE_LINK_CONTRACT_V1,
        integrationStatus:
          'NOT_ENABLED',
        currentLink,
      };
    }

    if (
      currentLink.status ===
        AssetFinancialLinkStatus.REQUESTED
    ) {
      currentLink =
        await this.recoverExistingFinanceDraft(
          businessId,
          currentLink,
        );

      if (
        currentLink.status ===
          AssetFinancialLinkStatus.REQUESTED &&
        !currentLink.financeFixedAssetId
      ) {
        const cancelled =
          await this.cancelLocalOnly(
            currentLink,
            actor,
            reason,
          );

        return {
          contractVersion:
            ASSET_FINANCE_LINK_CONTRACT_V1,
          integrationStatus:
            'CANCELLED',
          link: cancelled,
        };
      }
    }

    if (
      currentLink.status !==
        AssetFinancialLinkStatus.DRAFT_LINKED ||
      !currentLink.financeFixedAssetId ||
      currentLink.financeVersion == null
    ) {
      throw new ConflictException(
        'Only a pre-final REQUESTED or DRAFT_LINKED Finance link can be cancelled.',
      );
    }

    const financeAsset =
      await this.financeFixedAssets.cancelDraft(
        businessId,
        currentLink.financeFixedAssetId,
        {
          expectedVersion:
            currentLink.financeVersion,
          reason,
        },
        this.financeActor(
          actor,
          reason,
        ),
      );

    const cancelled =
      await this.prisma.assetFinancialLink.update({
        where: {
          id: currentLink.id,
        },
        data: {
          status:
            AssetFinancialLinkStatus.CANCELLED,
          openSlot: null,
          activeSlot: null,
          financeVersion:
            financeAsset.version,
          cancelledAt: new Date(),
          cancelledById:
            actor.userId,
          cancelledByName:
            actor.email || null,
          cancellationReason:
            reason,
          lastError: null,
          version: {
            increment: 1,
          },
        },
      });

    await this.audit({
      businessId,
      assetId: asset.id,
      entityId: cancelled.id,
      eventType:
        'ASSET_FINANCE_LINK_CANCELLED',
      actor,
      reason,
      beforeSnapshot:
        this.linkSnapshot(currentLink),
      afterSnapshot:
        this.linkSnapshot(cancelled),
    });

    return {
      contractVersion:
        ASSET_FINANCE_LINK_CONTRACT_V1,
      integrationStatus:
        'CANCELLED',
      link: cancelled,
    };
  }

  private async recoverOrCreateFinanceDraft(
    businessId: string,
    actor: AssetFinanceActor,
    asset: {
      id: string;
      assetNumber: string;
      name: string;
      description: string | null;
      category: {
        name: string;
      };
    },
    link: any,
  ) {
    const recovered =
      await this.recoverExistingFinanceDraft(
        businessId,
        link,
      );

    if (
      recovered.status ===
        AssetFinancialLinkStatus.DRAFT_LINKED ||
      recovered.status ===
        AssetFinancialLinkStatus.ACTIVE_LINKED
    ) {
      return recovered;
    }

    if (
      recovered.status !==
      AssetFinancialLinkStatus.REQUESTED
    ) {
      throw new ConflictException(
        `Finance link cannot create a fixed-asset draft while status is ${recovered.status}.`,
      );
    }

    const reason =
      `Physical Asset ${asset.assetNumber} normal Finance link`;

    const financeAsset =
      await this.financeFixedAssets.createDraft(
        businessId,
        {
          assetCode:
            recovered.financeAssetCode,
          name:
            asset.name,
          category:
            asset.category.name,
          description:
            asset.description ||
            `Physical Asset ${asset.assetNumber}`,
          sourceJournalLineId:
            recovered.sourceJournalLineId,
          acquisitionDate:
            recovered.acquisitionDate,
          depreciationStartDate:
            recovered.depreciationStartDate,
          acquisitionCost:
            recovered.acquisitionCost.toFixed(2),
          residualValue:
            recovered.residualValue.toFixed(2),
          depreciationMethod:
            recovered.depreciationMethod,
          usefulLifeMonths:
            recovered.usefulLifeMonths,
          annualRatePercent:
            recovered.annualRatePercent?.toFixed(4) ??
            undefined,
          reason,
        },
        this.financeActor(
          actor,
          reason,
        ),
      );

    const updated =
      await this.prisma.assetFinancialLink.update({
        where: {
          id: recovered.id,
        },
        data: {
          status:
            financeAsset.status ===
              FinanceFixedAssetStatus.ACTIVE
              ? AssetFinancialLinkStatus.ACTIVE_LINKED
              : AssetFinancialLinkStatus.DRAFT_LINKED,
          openSlot:
            financeAsset.status ===
              FinanceFixedAssetStatus.ACTIVE
              ? null
              : 'OPEN',
          activeSlot:
            financeAsset.status ===
              FinanceFixedAssetStatus.ACTIVE
              ? 'ACTIVE'
              : null,
          financeFixedAssetId:
            financeAsset.id,
          sourceJournalId:
            financeAsset.sourceJournalId,
          sourceJournalNumber:
            financeAsset.sourceJournalNumber,
          capitalizationDate:
            financeAsset.capitalizationDate,
          financeVersion:
            financeAsset.version,
          linkedAt: new Date(),
          linkedById:
            actor.userId,
          linkedByName:
            actor.email || null,
          activatedAt:
            financeAsset.activatedAt,
          lastError: null,
          version: {
            increment: 1,
          },
        },
      });

    await this.audit({
      businessId,
      assetId: asset.id,
      entityId: updated.id,
      eventType:
        financeAsset.status ===
          FinanceFixedAssetStatus.ACTIVE
          ? 'ASSET_FINANCE_LINK_RECOVERED_ACTIVE'
          : 'ASSET_FINANCE_LINK_DRAFT_CREATED',
      actor,
      reason,
      beforeSnapshot:
        this.linkSnapshot(recovered),
      afterSnapshot:
        this.linkSnapshot(updated),
    });

    return updated;
  }

  private async recoverExistingFinanceDraft(
    businessId: string,
    link: any,
  ) {
    const rows =
      await this.financeFixedAssets.list(
        businessId,
        {
          search:
            link.financeAssetCode,
        },
      );

    const exact =
      rows.find(
        (row: any) =>
          row.assetCode ===
          link.financeAssetCode,
      );

    if (!exact) {
      return link;
    }

    if (
      exact.sourceJournalLineId !==
        link.sourceJournalLineId ||
      new Prisma.Decimal(
        exact.acquisitionCost,
      ).toFixed(2) !==
        link.acquisitionCost.toFixed(2) ||
      new Date(
        exact.depreciationStartDate,
      ).toISOString() !==
        new Date(
          link.depreciationStartDate,
        ).toISOString()
    ) {
      throw new ConflictException(
        `Finance asset code ${link.financeAssetCode} already exists with accounting inputs that do not match this physical Asset link request.`,
      );
    }

    if (
      exact.status ===
      FinanceFixedAssetStatus.CANCELLED
    ) {
      const cancelled =
        await this.prisma.assetFinancialLink.update({
          where: {
            id: link.id,
          },
          data: {
            status:
              AssetFinancialLinkStatus.CANCELLED,
            openSlot: null,
            activeSlot: null,
            financeFixedAssetId:
              exact.id,
            financeVersion:
              exact.version,
            sourceJournalId:
              exact.sourceJournalId,
            sourceJournalNumber:
              exact.sourceJournalNumber,
            capitalizationDate:
              exact.capitalizationDate,
            cancelledAt:
              exact.cancelledAt ||
              new Date(),
            cancellationReason:
              exact.cancelReason ||
              'Finance fixed-asset draft was cancelled.',
            version: {
              increment: 1,
            },
          },
        });

      return cancelled;
    }

    if (
      exact.status !==
        FinanceFixedAssetStatus.DRAFT &&
      exact.status !==
        FinanceFixedAssetStatus.ACTIVE
    ) {
      throw new ConflictException(
        `Finance asset ${exact.assetCode} is in unsupported status ${exact.status} for normal physical-Asset linking.`,
      );
    }

    return this.prisma.assetFinancialLink.update({
      where: {
        id: link.id,
      },
      data: {
        status:
          exact.status ===
            FinanceFixedAssetStatus.ACTIVE
            ? AssetFinancialLinkStatus.ACTIVE_LINKED
            : AssetFinancialLinkStatus.DRAFT_LINKED,
        openSlot:
          exact.status ===
            FinanceFixedAssetStatus.ACTIVE
            ? null
            : 'OPEN',
        activeSlot:
          exact.status ===
            FinanceFixedAssetStatus.ACTIVE
            ? 'ACTIVE'
            : null,
        financeFixedAssetId:
          exact.id,
        sourceJournalId:
          exact.sourceJournalId,
        sourceJournalNumber:
          exact.sourceJournalNumber,
        capitalizationDate:
          exact.capitalizationDate,
        financeVersion:
          exact.version,
        linkedAt:
          link.linkedAt ||
          new Date(),
        activatedAt:
          exact.activatedAt ||
          link.activatedAt,
        lastError: null,
        version: {
          increment: 1,
        },
      },
    });
  }

  private async cancelLocalOnly(
    link: any,
    actor: AssetFinanceActor,
    reason: string,
  ) {
    const cancelled =
      await this.prisma.assetFinancialLink.update({
        where: {
          id: link.id,
        },
        data: {
          status:
            AssetFinancialLinkStatus.CANCELLED,
          openSlot: null,
          activeSlot: null,
          cancelledAt: new Date(),
          cancelledById:
            actor.userId,
          cancelledByName:
            actor.email || null,
          cancellationReason:
            reason,
          version: {
            increment: 1,
          },
        },
      });

    await this.audit({
      businessId:
        link.businessId,
      assetId:
        link.assetId,
      entityId:
        link.id,
      eventType:
        'ASSET_FINANCE_LINK_CANCELLED',
      actor,
      reason,
      beforeSnapshot:
        this.linkSnapshot(link),
      afterSnapshot:
        this.linkSnapshot(cancelled),
    });

    return cancelled;
  }

  private async requireAsset(
    businessId: string,
    assetId: string,
  ) {
    const asset =
      await this.prisma.asset.findFirst({
        where: {
          id: assetId,
          businessId,
        },
        include: {
          category: {
            select: {
              name: true,
            },
          },
        },
      });

    if (!asset) {
      throw new NotFoundException(
        'Physical Asset not found.',
      );
    }

    if (
      asset.lifecycleStatus ===
        AssetLifecycleStatus.CANCELLED ||
      asset.lifecycleStatus ===
        AssetLifecycleStatus.DISPOSED
    ) {
      throw new ConflictException(
        `Physical Asset cannot be linked to Finance while lifecycle status is ${asset.lifecycleStatus}.`,
      );
    }

    return asset;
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
        'Assets module is not enabled for this business.',
      );
    }

    if (outletId) {
      const outletSetting =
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
        outletSetting &&
        (
          outletSetting.businessId !==
            businessId ||
          !outletSetting.isEnabled
        )
      ) {
        throw new ForbiddenException(
          'Assets module is not enabled for this outlet.',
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

    return setting?.isEnabled === true;
  }

  private assertFinanceActor(
    actor: AssetFinanceActor,
  ) {
    if (
      ![
        'OWNER',
        'MANAGER',
        'ACCOUNTANT',
      ].includes(
        String(actor.role || '')
          .toUpperCase(),
      )
    ) {
      throw new ForbiddenException(
        'Normal Asset-to-Finance linking requires OWNER, MANAGER, or ACCOUNTANT authority.',
      );
    }
  }

  private financeActor(
    actor: AssetFinanceActor,
    reason?: string,
  ) {
    return {
      actorUserId:
        actor.userId,
      actorName:
        actor.email || undefined,
      actorRole:
        actor.role || undefined,
      reason:
        reason || undefined,
    };
  }

  private financeAssetCode(
    assetNumber: string,
    assetId: string,
    attemptNumber: number,
  ) {
    const normalized =
      String(assetNumber)
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '') ||
      'ASSET';

    const suffix =
      `-R${attemptNumber}-${assetId
        .slice(-6)
        .toUpperCase()}`;

    const available =
      Math.max(
        1,
        60 -
        'SZ-'.length -
        suffix.length,
      );

    return (
      'SZ-' +
      normalized.slice(
        0,
        available,
      ) +
      suffix
    ).slice(0, 60);
  }

  private requestFingerprint(
    payload: unknown,
  ) {
    return createHash('sha256')
      .update(
        JSON.stringify(payload),
      )
      .digest('hex');
  }

  private requiredText(
    value: unknown,
    label: string,
    max: number,
  ) {
    const text =
      String(value ?? '')
        .trim()
        .slice(0, max);

    if (!text) {
      throw new BadRequestException(
        `${label} is required.`,
      );
    }

    return text;
  }

  private optionalText(
    value: unknown,
    max: number,
  ) {
    const text =
      String(value ?? '')
        .trim()
        .slice(0, max);

    return text || null;
  }

  private date(
    value: unknown,
    label: string,
  ) {
    const parsed =
      new Date(
        String(value ?? ''),
      );

    if (
      Number.isNaN(
        parsed.getTime(),
      )
    ) {
      throw new BadRequestException(
        `${label} is invalid.`,
      );
    }

    return parsed;
  }

  private decimal(
    value: unknown,
    label: string,
  ) {
    try {
      const parsed =
        new Prisma.Decimal(
          String(value ?? ''),
        );

      if (!parsed.isFinite()) {
        throw new Error('not finite');
      }

      return parsed;
    } catch {
      throw new BadRequestException(
        `${label} is invalid.`,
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

  private linkSnapshot(
    link: any,
  ) {
    return {
      id: link.id,
      assetId: link.assetId,
      attemptNumber:
        link.attemptNumber,
      status: link.status,
      financeFixedAssetId:
        link.financeFixedAssetId,
      financeAssetCode:
        link.financeAssetCode,
      sourceJournalLineId:
        link.sourceJournalLineId,
      acquisitionDate:
        link.acquisitionDate,
      capitalizationDate:
        link.capitalizationDate,
      depreciationStartDate:
        link.depreciationStartDate,
      acquisitionCost:
        link.acquisitionCost?.toString?.() ??
        String(link.acquisitionCost),
      residualValue:
        link.residualValue?.toString?.() ??
        String(link.residualValue),
      depreciationMethod:
        link.depreciationMethod,
      usefulLifeMonths:
        link.usefulLifeMonths,
      annualRatePercent:
        link.annualRatePercent?.toString?.() ??
        null,
      financeVersion:
        link.financeVersion,
      version:
        link.version,
    };
  }

  private async audit(input: {
    businessId: string;
    assetId: string;
    entityId: string;
    eventType: string;
    actor: AssetFinanceActor;
    reason?: string | null;
    beforeSnapshot?: unknown;
    afterSnapshot?: unknown;
  }) {
    await this.prisma.assetAuditEvent.create({
      data: {
        businessId:
          input.businessId,
        assetId:
          input.assetId,
        entityType:
          'ASSET_FINANCIAL_LINK',
        entityId:
          input.entityId,
        eventType:
          input.eventType,
        actorUserId:
          input.actor.userId,
        reason:
          input.reason || null,
        beforeSnapshot:
          input.beforeSnapshot
            ? input.beforeSnapshot as
              Prisma.InputJsonValue
            : undefined,
        afterSnapshot:
          input.afterSnapshot
            ? input.afterSnapshot as
              Prisma.InputJsonValue
            : undefined,
        sourceModule:
          'ASSETS',
        sourceReference:
          ASSET_FINANCE_LINK_CONTRACT_V1,
      },
    });
  }
}
