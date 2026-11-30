import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import { CustomerMarketingCampaignStatus } from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CreateCustomerMarketingCampaignDto, UpdateCustomerMarketingCampaignDto } from '../dto/customer-marketing.dto';
import { CustomerMarketingService } from './customer-marketing.service';
import { StaffPermissionService } from '../../staff/services/staff-permission.service';

/**
 * CRM-F1B1: strict read-only outlet view. Global campaigns (empty outletIds)
 * and records spanning an unauthorized outlet are intentionally omitted.
 * Do not use this contract to grant access to audience contacts or mutation APIs.
 */
@Injectable()
export class CustomerMarketingOutletReadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly staffPermissions: StaffPermissionService,
    private readonly marketing: CustomerMarketingService,
  ) {}

  /** Check *every* target outlet, not merely the selected outlet in PermissionsGuard. */
  private async assertManageableOutlets(
    user: { userId: string; businessId: string; role: string },
    outletIds: string[],
  ) {
    const businessId = String(user.businessId || '').trim();
    const userId = String(user.userId || '').trim();
    if (!businessId || !userId) {
      throw new ForbiddenException('Authenticated CRM access required.');
    }
    if (!Array.isArray(outletIds) || !outletIds.length ||
        outletIds.some((id) => typeof id !== 'string' || !id.trim()) ||
        new Set(outletIds).size !== outletIds.length) {
      throw new BadRequestException('Choose at least one distinct outlet for an outlet campaign.');
    }
    const known = await this.prisma.outlet.findMany({
      where: { businessId, id: { in: outletIds } },
      select: { id: true },
    });
    if (known.length !== outletIds.length) {
      throw new ForbiddenException('Campaign outlet scope is not authorized.');
    }
    for (const outletId of outletIds) {
      const permissions = await this.staffPermissions.getEffectivePermissions(user, businessId, outletId);
      if (!permissions.includes('*') && !permissions.includes('crm.campaign.manage')) {
        throw new ForbiddenException('Campaign management requires permission in every selected outlet.');
      }
    }
  }

  /** Business-wide associations have no per-outlet audience guarantee yet. */
  private assertNoCrossScopeLinks(dto: {
    segmentId?: string | null;
    offerId?: string | null;
    rewardProgrammeId?: string | null;
  }) {
    if (dto.segmentId || dto.offerId || dto.rewardProgrammeId) {
      throw new BadRequestException('Outlet draft campaigns cannot link business-wide segments, offers, or rewards.');
    }
  }

  async createOutletCampaign(
    user: { userId: string; businessId: string; role: string },
    dto: CreateCustomerMarketingCampaignDto,
  ) {
    this.assertNoCrossScopeLinks(dto);
    await this.assertManageableOutlets(user, dto.outletIds || []);
    // Existing marketing service keeps consent mandatory, writes audit, and creates DRAFT.
    return this.marketing.createCampaign(user.businessId, user.userId, {
      ...dto, consentRequired: true, segmentId: undefined,
      offerId: undefined, rewardProgrammeId: undefined,
    });
  }

  async updateOutletCampaign(
    user: { userId: string; businessId: string; role: string },
    campaignId: string,
    dto: UpdateCustomerMarketingCampaignDto,
  ) {
    this.assertNoCrossScopeLinks(dto);
    const current = await this.prisma.customerMarketingCampaign.findFirst({
      where: { businessId: user.businessId, id: campaignId },
      select: { outletIds: true, segmentId: true, offerId: true, rewardProgrammeId: true, status: true },
    });
    if (!current || current.status !== CustomerMarketingCampaignStatus.DRAFT ||
        current.segmentId || current.offerId || current.rewardProgrammeId) {
      throw new ForbiddenException('Only eligible outlet-only draft campaigns can be edited.');
    }
    await this.assertManageableOutlets(user, current.outletIds);
    const targetOutlets = dto.outletIds === undefined ? current.outletIds : dto.outletIds;
    await this.assertManageableOutlets(user, targetOutlets);
    return this.marketing.updateCampaign(user.businessId, user.userId, campaignId, {
      ...dto, consentRequired: true, segmentId: undefined,
      offerId: undefined, rewardProgrammeId: undefined,
    });
  }

  /**
   * F1B2B1: a conservative, contact-free estimate for outlet-only DRAFT campaigns.
   * Only ACTIVE consenting customers with a FINALIZED invoice from a linked
   * order attributed to one of the campaign's authorized Business Day outlets
   * are counted. Business-wide identities, imported records, unlinked invoices,
   * segment audiences and global campaigns are deliberately excluded.
   * This is not a delivery list, publishing authorization or a replacement
   * for a standalone CRM-originated visit/transaction source.
   */
  async audienceEligibility(
    user: { userId: string; businessId: string; role: string },
    campaignId: string,
  ) {
    const businessId = String(user.businessId || '').trim();
    const id = String(campaignId || '').trim();
    if (!businessId || !String(user.userId || '').trim() || !id) {
      throw new ForbiddenException('Authenticated CRM campaign access required.');
    }
    const campaign = await this.prisma.customerMarketingCampaign.findFirst({
      where: { id, businessId },
      select: {
        id: true, status: true, outletIds: true, segmentId: true,
        offerId: true, rewardProgrammeId: true,
      },
    });
    if (!campaign || campaign.status !== CustomerMarketingCampaignStatus.DRAFT ||
        campaign.segmentId || campaign.offerId || campaign.rewardProgrammeId ||
        campaign.outletIds.length === 0) {
      throw new ForbiddenException('Audience eligibility is limited to outlet-only campaign drafts.');
    }
    await this.assertManageableOutlets(user, campaign.outletIds);
    const eligibleCustomers = await this.prisma.customer.count({
      where: {
        businessId,
        status: 'ACTIVE',
        marketingConsent: true,
        orders: {
          some: {
            businessId,
            businessDay: { is: { businessId, outletId: { in: campaign.outletIds } } },
            taxInvoice: { is: { businessId, status: 'FINALIZED' } },
          },
        },
      },
    });
    return {
      campaignId: campaign.id,
      scope: 'VERIFIED_FINALIZED_INVOICE_OUTLETS_ONLY' as const,
      outletIds: campaign.outletIds,
      consentRequired: true,
      eligibleCustomers,
      customerContactsIncluded: false,
      audienceDeliveryAvailable: false,
      campaignActivationAvailable: false,
      excludesUnverifiedAndStandaloneActivity: true,
    };
  }

  async workspace(user: { userId: string; businessId: string; role: string }) {
    const businessId = String(user.businessId || '').trim();
    const userId = String(user.userId || '').trim();
    if (!businessId || !userId) {
      throw new ForbiddenException('Authenticated CRM business access required.');
    }
    const businessOutlets = await this.prisma.outlet.findMany({
      where: { businessId },
      select: { id: true, name: true, code: true, status: true },
      orderBy: { name: 'asc' },
    });
    const permitted = await Promise.all(businessOutlets.map(async (outlet) => {
      const effective = await this.staffPermissions.getEffectivePermissions(user, businessId, outlet.id);
      return effective.includes('*') || effective.includes('crm.marketing.view') ? outlet : null;
    }));
    const outlets = permitted.filter((outlet): outlet is NonNullable<typeof outlet> => outlet !== null);
    if (!outlets.length) {
      throw new ForbiddenException('No authorized CRM marketing outlets.');
    }
    const outletIds = outlets.map((outlet) => outlet.id);
    const allowed = new Set(outletIds);
    const [campaignRows, offerRows] = await Promise.all([
      this.prisma.customerMarketingCampaign.findMany({
        where: { businessId, outletIds: { hasSome: outletIds } },
        orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
        select: { id: true, code: true, name: true, status: true, outletIds: true, startsAt: true, endsAt: true, updatedAt: true },
      }),
      this.prisma.customerMarketingOffer.findMany({
        where: { businessId, outletIds: { hasSome: outletIds } },
        orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
        select: { id: true, code: true, name: true, status: true, outletIds: true, startsAt: true, endsAt: true, updatedAt: true },
      }),
    ]);
    // Do not disclose a multi-outlet campaign if ANY of its scopes is unauthorized.
    const fullyAllowed = (record: { outletIds: string[] }) =>
      record.outletIds.length > 0 && record.outletIds.every((id) => allowed.has(id));
    return {
      scope: 'AUTHORIZED_OUTLETS_ONLY' as const,
      excludesGlobalAndCrossScopeRecords: true,
      audienceContactsAvailable: false,
      managementAvailable: false,
      outlets,
      campaigns: campaignRows.filter(fullyAllowed),
      offers: offerRows.filter(fullyAllowed),
    };
  }
}
