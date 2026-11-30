import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerMarketingCampaignStatus,
  CustomerMarketingOfferKind,
  CustomerMarketingOfferMode,
  CustomerMarketingOfferStatus,
  CustomerSegmentStatus,
  CustomerStatus,
  Prisma,
  RewardProgrammeStatus,
} from '@prisma/client';
import { PrismaService } from '../../../database/prisma/prisma.service';
import {
  CreateCustomerMarketingCampaignDto,
  CreateCustomerMarketingOfferDto,
  CustomerMarketingLifecycleAction,
  UpdateCustomerMarketingCampaignDto,
  UpdateCustomerMarketingOfferDto,
} from '../dto/customer-marketing.dto';
import { CustomerSegmentsService } from './customer-segments.service';

@Injectable()
export class CustomerMarketingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly segments: CustomerSegmentsService,
  ) {}

  private clean(value: unknown) {
    return String(value ?? '').trim();
  }

  private json(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value ?? {})) as Prisma.InputJsonValue;
  }

  private code(value: unknown, fallback: string) {
    const raw = this.clean(value || fallback)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);

    if (!raw) {
      throw new BadRequestException('A valid code could not be generated.');
    }

    return raw;
  }

  private optionalDate(value?: string | null) {
    if (!this.clean(value)) return null;
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) {
      throw new BadRequestException(`Invalid date/time: ${value}`);
    }
    return date;
  }

  private dates(values?: string[]) {
    return (values || []).map((value) => {
      const date = this.optionalDate(value);
      if (!date) {
        throw new BadRequestException('Invalid blackout date.');
      }
      return date;
    });
  }

  private validateWindow(startsAt: Date | null, endsAt: Date | null) {
    if (startsAt && endsAt && endsAt <= startsAt) {
      throw new BadRequestException('End date/time must be after the start date/time.');
    }
  }

  private validateClock(value?: string | null) {
    if (!this.clean(value)) return null;
    const text = this.clean(value);
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) {
      throw new BadRequestException('Time windows must use 24-hour HH:mm format.');
    }
    return text;
  }

  private validateDays(values?: number[]) {
    const unique = [...new Set(values || [])];
    if (unique.some((value) => value < 0 || value > 6)) {
      throw new BadRequestException('Days of week must be between 0 (Sunday) and 6 (Saturday).');
    }
    return unique.sort((a, b) => a - b);
  }

  private async audit(
    tx: Prisma.TransactionClient,
    input: {
      businessId: string;
      entityType: 'CAMPAIGN' | 'OFFER';
      entityId: string;
      actorUserId?: string | null;
      action: string;
      reason?: string | null;
      beforeState?: unknown;
      afterState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.customerMarketingAuditEvent.create({
      data: {
        businessId: input.businessId,
        entityType: input.entityType,
        entityId: input.entityId,
        actorUserId: input.actorUserId || null,
        action: input.action,
        reason: input.reason || null,
        beforeState:
          input.beforeState === undefined ? undefined : this.json(input.beforeState),
        afterState:
          input.afterState === undefined ? undefined : this.json(input.afterState),
        metadata:
          input.metadata === undefined ? undefined : this.json(input.metadata),
      },
    });
  }

  private async assertOutletIds(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletIds: string[],
  ) {
    const unique = [...new Set(outletIds.filter(Boolean))];
    if (!unique.length) return [];

    const count = await tx.outlet.count({
      where: { businessId, id: { in: unique } },
    });

    if (count !== unique.length) {
      throw new BadRequestException('One or more selected outlets do not belong to this business.');
    }

    return unique;
  }

  private async assertSegment(
    tx: Prisma.TransactionClient,
    businessId: string,
    segmentId?: string | null,
  ) {
    const id = this.clean(segmentId);
    if (!id) return null;

    const segment = await tx.customerSegment.findFirst({
      where: { id, businessId, status: CustomerSegmentStatus.ACTIVE },
      select: { id: true },
    });

    if (!segment) {
      throw new BadRequestException('Selected customer segment is not active or does not belong to this business.');
    }

    return id;
  }

  private async assertOffer(
    tx: Prisma.TransactionClient,
    businessId: string,
    offerId?: string | null,
  ) {
    const id = this.clean(offerId);
    if (!id) return null;

    const offer = await tx.customerMarketingOffer.findFirst({
      where: { id, businessId, status: { not: CustomerMarketingOfferStatus.ARCHIVED } },
      select: { id: true },
    });

    if (!offer) {
      throw new BadRequestException('Selected offer is unavailable.');
    }

    return id;
  }

  private async assertRewardProgramme(
    tx: Prisma.TransactionClient,
    businessId: string,
    programmeId?: string | null,
  ) {
    const id = this.clean(programmeId);
    if (!id) return null;

    const programme = await tx.customerRewardProgramme.findFirst({
      where: {
        id,
        businessId,
        status: { not: RewardProgrammeStatus.ARCHIVED },
      },
      select: { id: true },
    });

    if (!programme) {
      throw new BadRequestException('Selected loyalty programme is unavailable.');
    }

    return id;
  }

  private async campaign(businessId: string, campaignId: string) {
    const row = await this.prisma.customerMarketingCampaign.findFirst({
      where: { id: campaignId, businessId },
    });
    if (!row) throw new NotFoundException('Marketing campaign not found.');
    return row;
  }

  private async offer(businessId: string, offerId: string) {
    const row = await this.prisma.customerMarketingOffer.findFirst({
      where: { id: offerId, businessId },
    });
    if (!row) throw new NotFoundException('Marketing offer not found.');
    return row;
  }

  async catalogue(businessId: string) {
    const [segments, outlets, programmes, offers] = await Promise.all([
      this.prisma.customerSegment.findMany({
        where: { businessId, status: CustomerSegmentStatus.ACTIVE },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, type: true },
      }),
      this.prisma.outlet.findMany({
        where: { businessId },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, code: true, status: true },
      }),
      this.prisma.customerRewardProgramme.findMany({
        where: {
          businessId,
          status: { in: [RewardProgrammeStatus.ACTIVE, RewardProgrammeStatus.SCHEDULED] },
        },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true, status: true },
      }),
      this.prisma.customerMarketingOffer.findMany({
        where: {
          businessId,
          status: { not: CustomerMarketingOfferStatus.ARCHIVED },
        },
        orderBy: { name: 'asc' },
        select: { id: true, code: true, name: true, status: true, kind: true },
      }),
    ]);

    return {
      segments,
      outlets,
      programmes,
      offers,
      transport: {
        available: false,
        mode: 'ADAPTER_REQUIRED',
        message:
          'No governed SMS/email transport authority is installed. Campaign targeting and lifecycle are production-governed; outbound delivery requires a future communication adapter.',
      },
      checkoutOfferApplication: {
        available: false,
        mode: 'POS_BILLING_ADAPTER_REQUIRED',
        message:
          'Offers are governed CRM definitions. Applying a discount to checkout requires an explicit POS/Billing adapter so CRM never rewrites fiscal calculations.',
      },
    };
  }

  async listCampaigns(
    businessId: string,
    status?: CustomerMarketingCampaignStatus,
  ) {
    return this.prisma.customerMarketingCampaign.findMany({
      where: {
        businessId,
        ...(status ? { status } : {}),
      },
      orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
    });
  }

  async createCampaign(
    businessId: string,
    actorUserId: string,
    dto: CreateCustomerMarketingCampaignDto,
  ) {
    if (dto.consentRequired === false) {
      throw new BadRequestException('Marketing campaigns require customer consent.');
    }

    const name = this.clean(dto.name);
    if (!name) throw new BadRequestException('Campaign name is required.');

    const startsAt = this.optionalDate(dto.startsAt);
    const endsAt = this.optionalDate(dto.endsAt);
    this.validateWindow(startsAt, endsAt);

    return this.prisma.$transaction(async (tx) => {
      const outletIds = await this.assertOutletIds(tx, businessId, dto.outletIds || []);
      const segmentId = await this.assertSegment(tx, businessId, dto.segmentId);
      const offerId = await this.assertOffer(tx, businessId, dto.offerId);
      const rewardProgrammeId = await this.assertRewardProgramme(
        tx,
        businessId,
        dto.rewardProgrammeId,
      );

      const row = await tx.customerMarketingCampaign.create({
        data: {
          businessId,
          code: this.code(dto.code, name),
          name,
          description: this.clean(dto.description) || null,
          objective: this.clean(dto.objective) || null,
          segmentId,
          outletIds,
          consentRequired: true,
          startsAt,
          endsAt,
          daysOfWeek: this.validateDays(dto.daysOfWeek),
          startTime: this.validateClock(dto.startTime),
          endTime: this.validateClock(dto.endTime),
          blackoutDates: this.dates(dto.blackoutDates),
          offerId,
          rewardProgrammeId,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      });

      await this.audit(tx, {
        businessId,
        entityType: 'CAMPAIGN',
        entityId: row.id,
        actorUserId,
        action: 'CAMPAIGN_CREATED',
        afterState: row,
      });

      return row;
    });
  }

  async updateCampaign(
    businessId: string,
    actorUserId: string,
    campaignId: string,
    dto: UpdateCustomerMarketingCampaignDto,
  ) {
    if (dto.consentRequired === false) {
      throw new BadRequestException('Marketing campaigns require customer consent.');
    }

    const current = await this.campaign(businessId, campaignId);
    if (
      current.status !== CustomerMarketingCampaignStatus.DRAFT &&
      current.status !== CustomerMarketingCampaignStatus.PAUSED &&
      current.status !== CustomerMarketingCampaignStatus.SCHEDULED
    ) {
      throw new ConflictException('Only draft, scheduled, or paused campaigns can be edited.');
    }

    const startsAt =
      dto.startsAt === undefined ? current.startsAt : this.optionalDate(dto.startsAt);
    const endsAt =
      dto.endsAt === undefined ? current.endsAt : this.optionalDate(dto.endsAt);
    this.validateWindow(startsAt, endsAt);

    return this.prisma.$transaction(async (tx) => {
      const outletIds =
        dto.outletIds === undefined
          ? current.outletIds
          : await this.assertOutletIds(tx, businessId, dto.outletIds);

      const segmentId =
        dto.segmentId === undefined
          ? current.segmentId
          : await this.assertSegment(tx, businessId, dto.segmentId);

      const offerId =
        dto.offerId === undefined
          ? current.offerId
          : await this.assertOffer(tx, businessId, dto.offerId);

      const rewardProgrammeId =
        dto.rewardProgrammeId === undefined
          ? current.rewardProgrammeId
          : await this.assertRewardProgramme(tx, businessId, dto.rewardProgrammeId);

      const row = await tx.customerMarketingCampaign.update({
        where: { id: current.id },
        data: {
          name: dto.name === undefined ? undefined : this.clean(dto.name),
          description:
            dto.description === undefined ? undefined : this.clean(dto.description) || null,
          objective:
            dto.objective === undefined ? undefined : this.clean(dto.objective) || null,
          segmentId,
          outletIds,
          consentRequired: true,
          startsAt,
          endsAt,
          daysOfWeek:
            dto.daysOfWeek === undefined ? undefined : this.validateDays(dto.daysOfWeek),
          startTime:
            dto.startTime === undefined ? undefined : this.validateClock(dto.startTime),
          endTime:
            dto.endTime === undefined ? undefined : this.validateClock(dto.endTime),
          blackoutDates:
            dto.blackoutDates === undefined ? undefined : this.dates(dto.blackoutDates),
          offerId,
          rewardProgrammeId,
          updatedByUserId: actorUserId,
        },
      });

      await this.audit(tx, {
        businessId,
        entityType: 'CAMPAIGN',
        entityId: row.id,
        actorUserId,
        action: 'CAMPAIGN_UPDATED',
        beforeState: current,
        afterState: row,
      });

      return row;
    });
  }

  async campaignAudience(businessId: string, campaignId: string) {
    const campaign = await this.campaign(businessId, campaignId);

    let sourceItems: Array<{
      id: string;
      displayName: string;
      phone?: string | null;
      email?: string | null;
      marketingConsent?: boolean;
    }>;
    let sourceCount: number;
    let truncated = false;

    if (campaign.segmentId) {
      const preview = await this.segments.preview(businessId, campaign.segmentId);
      sourceItems = preview.items;
      sourceCount = preview.count;
      truncated = preview.truncated;
    } else {
      const customers = await this.prisma.customer.findMany({
        where: { businessId, status: CustomerStatus.ACTIVE },
        orderBy: { updatedAt: 'desc' },
        take: 100,
        select: {
          id: true,
          displayName: true,
          phone: true,
          email: true,
          marketingConsent: true,
        },
      });
      sourceItems = customers;
      sourceCount = await this.prisma.customer.count({
        where: { businessId, status: CustomerStatus.ACTIVE },
      });
      truncated = sourceCount > customers.length;
    }

    // Consent is mandatory for marketing contact disclosure, including legacy campaigns
    // that were previously saved with consentRequired=false.
    const items = sourceItems.filter((customer) => customer.marketingConsent === true);

    let count = items.length;
    let estimated = false;

    if (truncated) {
      // A dynamic/manual segment preview intentionally caps rows at 100.
      // Keep the count conservative and make the estimation visible.
      count = items.length;
      estimated = true;
    }

    return {
      campaignId,
      segmentId: campaign.segmentId,
      consentRequired: true,
      count,
      sourceCount,
      estimated,
      truncated,
      items: items.slice(0, 100),
    };
  }

  private targetStatus(startsAt: Date | null) {
    return startsAt && startsAt.getTime() > Date.now()
      ? CustomerMarketingCampaignStatus.SCHEDULED
      : CustomerMarketingCampaignStatus.ACTIVE;
  }

  async campaignLifecycle(
    businessId: string,
    actorUserId: string,
    campaignId: string,
    action: CustomerMarketingLifecycleAction,
    reason: string,
  ) {
    const current = await this.campaign(businessId, campaignId);
    const cleanReason = this.clean(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('A governance reason of at least 3 characters is required.');
    }

    let status: CustomerMarketingCampaignStatus;
    let data: Prisma.CustomerMarketingCampaignUpdateInput;

    if (
      action === CustomerMarketingLifecycleAction.ACTIVATE ||
      action === CustomerMarketingLifecycleAction.RESUME
    ) {
      if (
        current.status === CustomerMarketingCampaignStatus.ENDED ||
        current.status === CustomerMarketingCampaignStatus.ARCHIVED
      ) {
        throw new ConflictException('Ended or archived campaigns cannot be activated.');
      }

      const audience = await this.campaignAudience(businessId, campaignId);
      if (audience.count < 1) {
        throw new ConflictException(
          'Campaign activation requires at least one currently eligible customer.',
        );
      }

      status = this.targetStatus(current.startsAt);
      data = {
        status,
        activatedAt:
          current.activatedAt ??
          (status === CustomerMarketingCampaignStatus.ACTIVE ? new Date() : null),
        pausedAt: null,
        audienceSnapshotCount: audience.count,
        updatedByUserId: actorUserId,
      };
    } else if (action === CustomerMarketingLifecycleAction.PAUSE) {
      if (
        current.status !== CustomerMarketingCampaignStatus.ACTIVE &&
        current.status !== CustomerMarketingCampaignStatus.SCHEDULED
      ) {
        throw new ConflictException('Only active or scheduled campaigns can be paused.');
      }
      status = CustomerMarketingCampaignStatus.PAUSED;
      data = { status, pausedAt: new Date(), updatedByUserId: actorUserId };
    } else if (action === CustomerMarketingLifecycleAction.END) {
      if (
        current.status === CustomerMarketingCampaignStatus.ENDED ||
        current.status === CustomerMarketingCampaignStatus.ARCHIVED
      ) {
        throw new ConflictException('Campaign is already closed.');
      }
      status = CustomerMarketingCampaignStatus.ENDED;
      data = { status, endedAt: new Date(), updatedByUserId: actorUserId };
    } else {
      if (current.status !== CustomerMarketingCampaignStatus.ENDED) {
        throw new ConflictException('End a campaign before archiving it.');
      }
      status = CustomerMarketingCampaignStatus.ARCHIVED;
      data = {
        status,
        archivedAt: new Date(),
        archiveReason: cleanReason,
        updatedByUserId: actorUserId,
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.customerMarketingCampaign.update({
        where: { id: current.id },
        data,
      });

      await this.audit(tx, {
        businessId,
        entityType: 'CAMPAIGN',
        entityId: row.id,
        actorUserId,
        action: `CAMPAIGN_${action}`,
        reason: cleanReason,
        beforeState: current,
        afterState: row,
      });

      return row;
    });
  }

  async listOffers(
    businessId: string,
    status?: CustomerMarketingOfferStatus,
  ) {
    return this.prisma.customerMarketingOffer.findMany({
      where: { businessId, ...(status ? { status } : {}) },
      orderBy: [{ updatedAt: 'desc' }, { name: 'asc' }],
    });
  }

  private validateOfferValues(input: {
    mode: CustomerMarketingOfferMode;
    kind: CustomerMarketingOfferKind;
    couponCode?: string | null;
    discountPercent?: number | Prisma.Decimal | null;
    discountAmount?: number | Prisma.Decimal | null;
  }) {
    if (
      input.mode === CustomerMarketingOfferMode.COUPON &&
      !this.clean(input.couponCode)
    ) {
      throw new BadRequestException('Coupon offers require a coupon code.');
    }

    if (input.kind === CustomerMarketingOfferKind.PERCENT_DISCOUNT) {
      const value = Number(input.discountPercent || 0);
      if (!(value > 0 && value <= 100)) {
        throw new BadRequestException('Percentage offers require a discount between 0 and 100.');
      }
    }

    if (input.kind === CustomerMarketingOfferKind.FIXED_DISCOUNT) {
      const value = Number(input.discountAmount || 0);
      if (!(value > 0)) {
        throw new BadRequestException('Fixed discount offers require a positive amount.');
      }
    }
  }

  async createOffer(
    businessId: string,
    actorUserId: string,
    dto: CreateCustomerMarketingOfferDto,
  ) {
    const name = this.clean(dto.name);
    if (!name) throw new BadRequestException('Offer name is required.');

    this.validateOfferValues(dto);

    const startsAt = this.optionalDate(dto.startsAt);
    const endsAt = this.optionalDate(dto.endsAt);
    this.validateWindow(startsAt, endsAt);

    return this.prisma.$transaction(async (tx) => {
      const outletIds = await this.assertOutletIds(tx, businessId, dto.outletIds || []);
      const segmentId = await this.assertSegment(tx, businessId, dto.segmentId);

      const row = await tx.customerMarketingOffer.create({
        data: {
          businessId,
          code: this.code(dto.code, name),
          name,
          description: this.clean(dto.description) || null,
          mode: dto.mode,
          kind: dto.kind,
          couponCode:
            dto.mode === CustomerMarketingOfferMode.COUPON
              ? this.clean(dto.couponCode).toUpperCase()
              : null,
          discountPercent: dto.discountPercent,
          discountAmount: dto.discountAmount,
          minimumSpend: dto.minimumSpend || 0,
          targetConfig: dto.targetConfig ? this.json(dto.targetConfig) : undefined,
          segmentId,
          outletIds,
          startsAt,
          endsAt,
          maxTotalUses: dto.maxTotalUses,
          maxUsesPerCustomer: dto.maxUsesPerCustomer,
          stackingAllowed: dto.stackingAllowed === true,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      });

      await this.audit(tx, {
        businessId,
        entityType: 'OFFER',
        entityId: row.id,
        actorUserId,
        action: 'OFFER_CREATED',
        afterState: row,
      });

      return row;
    });
  }

  async updateOffer(
    businessId: string,
    actorUserId: string,
    offerId: string,
    dto: UpdateCustomerMarketingOfferDto,
  ) {
    const current = await this.offer(businessId, offerId);
    if (
      current.status !== CustomerMarketingOfferStatus.DRAFT &&
      current.status !== CustomerMarketingOfferStatus.PAUSED &&
      current.status !== CustomerMarketingOfferStatus.SCHEDULED
    ) {
      throw new ConflictException('Only draft, scheduled, or paused offers can be edited.');
    }

    const mode = dto.mode ?? current.mode;
    const kind = dto.kind ?? current.kind;
    const couponCode =
      mode === CustomerMarketingOfferMode.COUPON
        ? dto.couponCode === undefined
          ? current.couponCode
          : this.clean(dto.couponCode).toUpperCase()
        : null;

    const discountPercent =
      dto.discountPercent === undefined
        ? current.discountPercent
        : dto.discountPercent;
    const discountAmount =
      dto.discountAmount === undefined
        ? current.discountAmount
        : dto.discountAmount;

    this.validateOfferValues({
      mode,
      kind,
      couponCode,
      discountPercent,
      discountAmount,
    });

    const startsAt =
      dto.startsAt === undefined ? current.startsAt : this.optionalDate(dto.startsAt);
    const endsAt =
      dto.endsAt === undefined ? current.endsAt : this.optionalDate(dto.endsAt);
    this.validateWindow(startsAt, endsAt);

    return this.prisma.$transaction(async (tx) => {
      const outletIds =
        dto.outletIds === undefined
          ? current.outletIds
          : await this.assertOutletIds(tx, businessId, dto.outletIds);
      const segmentId =
        dto.segmentId === undefined
          ? current.segmentId
          : await this.assertSegment(tx, businessId, dto.segmentId);

      const row = await tx.customerMarketingOffer.update({
        where: { id: current.id },
        data: {
          name: dto.name === undefined ? undefined : this.clean(dto.name),
          description:
            dto.description === undefined ? undefined : this.clean(dto.description) || null,
          mode,
          kind,
          couponCode,
          discountPercent,
          discountAmount,
          minimumSpend:
            dto.minimumSpend === undefined ? undefined : dto.minimumSpend,
          targetConfig:
            dto.targetConfig === undefined ? undefined : this.json(dto.targetConfig),
          segmentId,
          outletIds,
          startsAt,
          endsAt,
          maxTotalUses:
            dto.maxTotalUses === undefined ? undefined : dto.maxTotalUses,
          maxUsesPerCustomer:
            dto.maxUsesPerCustomer === undefined
              ? undefined
              : dto.maxUsesPerCustomer,
          stackingAllowed:
            dto.stackingAllowed === undefined ? undefined : dto.stackingAllowed,
          updatedByUserId: actorUserId,
        },
      });

      await this.audit(tx, {
        businessId,
        entityType: 'OFFER',
        entityId: row.id,
        actorUserId,
        action: 'OFFER_UPDATED',
        beforeState: current,
        afterState: row,
      });

      return row;
    });
  }

  private offerTargetStatus(startsAt: Date | null) {
    return startsAt && startsAt.getTime() > Date.now()
      ? CustomerMarketingOfferStatus.SCHEDULED
      : CustomerMarketingOfferStatus.ACTIVE;
  }

  async offerLifecycle(
    businessId: string,
    actorUserId: string,
    offerId: string,
    action: CustomerMarketingLifecycleAction,
    reason: string,
  ) {
    const current = await this.offer(businessId, offerId);
    const cleanReason = this.clean(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('A governance reason of at least 3 characters is required.');
    }

    let data: Prisma.CustomerMarketingOfferUpdateInput;

    if (
      action === CustomerMarketingLifecycleAction.ACTIVATE ||
      action === CustomerMarketingLifecycleAction.RESUME
    ) {
      if (
        current.status === CustomerMarketingOfferStatus.ENDED ||
        current.status === CustomerMarketingOfferStatus.ARCHIVED
      ) {
        throw new ConflictException('Ended or archived offers cannot be activated.');
      }
      data = {
        status: this.offerTargetStatus(current.startsAt),
        activatedAt: current.activatedAt || new Date(),
        pausedAt: null,
        updatedByUserId: actorUserId,
      };
    } else if (action === CustomerMarketingLifecycleAction.PAUSE) {
      if (
        current.status !== CustomerMarketingOfferStatus.ACTIVE &&
        current.status !== CustomerMarketingOfferStatus.SCHEDULED
      ) {
        throw new ConflictException('Only active or scheduled offers can be paused.');
      }
      data = {
        status: CustomerMarketingOfferStatus.PAUSED,
        pausedAt: new Date(),
        updatedByUserId: actorUserId,
      };
    } else if (action === CustomerMarketingLifecycleAction.END) {
      if (
        current.status === CustomerMarketingOfferStatus.ENDED ||
        current.status === CustomerMarketingOfferStatus.ARCHIVED
      ) {
        throw new ConflictException('Offer is already closed.');
      }
      data = {
        status: CustomerMarketingOfferStatus.ENDED,
        endedAt: new Date(),
        updatedByUserId: actorUserId,
      };
    } else {
      if (current.status !== CustomerMarketingOfferStatus.ENDED) {
        throw new ConflictException('End an offer before archiving it.');
      }
      data = {
        status: CustomerMarketingOfferStatus.ARCHIVED,
        archivedAt: new Date(),
        archiveReason: cleanReason,
        updatedByUserId: actorUserId,
      };
    }

    return this.prisma.$transaction(async (tx) => {
      const row = await tx.customerMarketingOffer.update({
        where: { id: current.id },
        data,
      });

      await this.audit(tx, {
        businessId,
        entityType: 'OFFER',
        entityId: row.id,
        actorUserId,
        action: `OFFER_${action}`,
        reason: cleanReason,
        beforeState: current,
        afterState: row,
      });

      return row;
    });
  }

  async activity(businessId: string) {
    const [
      marketing,
      customers,
      segments,
      rewards,
      tiers,
    ] = await Promise.all([
      this.prisma.customerMarketingAuditEvent.findMany({
        where: { businessId },
        orderBy: { createdAt: 'desc' },
        take: 120,
      }),
      this.prisma.customerAuditEvent.findMany({
        where: { businessId },
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      this.prisma.customerSegmentAuditEvent.findMany({
        where: { businessId },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
      this.prisma.customerRewardAuditEvent.findMany({
        where: { businessId },
        orderBy: { createdAt: 'desc' },
        take: 60,
      }),
      this.prisma.customerLoyaltyTierAuditEvent.findMany({
        where: { businessId },
        orderBy: { createdAt: 'desc' },
        take: 40,
      }),
    ]);

    const events = [
      ...marketing.map((event) => ({
        id: `marketing:${event.id}`,
        source: 'MARKETING',
        entityType: event.entityType,
        entityId: event.entityId,
        action: event.action,
        reason: event.reason,
        actorUserId: event.actorUserId,
        createdAt: event.createdAt,
        metadata: event.metadata,
      })),
      ...customers.map((event) => ({
        id: `customer:${event.id}`,
        source: 'CUSTOMER',
        entityType: 'CUSTOMER',
        entityId: event.customerId,
        action: event.action,
        reason: event.reason,
        actorUserId: event.actorUserId,
        createdAt: event.createdAt,
        metadata: event.metadata,
      })),
      ...segments.map((event) => ({
        id: `segment:${event.id}`,
        source: 'SEGMENT',
        entityType: 'SEGMENT',
        entityId: event.segmentId,
        action: event.action,
        reason: event.reason,
        actorUserId: event.actorUserId,
        createdAt: event.createdAt,
        metadata: event.metadata,
      })),
      ...rewards.map((event) => ({
        id: `reward:${event.id}`,
        source: 'REWARD',
        entityType: 'REWARD',
        entityId: event.programmeId || event.entitlementId,
        action: event.action,
        reason: event.reason,
        actorUserId: event.actorUserId,
        createdAt: event.createdAt,
        metadata: event.metadata,
      })),
      ...tiers.map((event) => ({
        id: `tier:${event.id}`,
        source: 'TIER',
        entityType: 'TIER',
        entityId: event.tierId || event.customerId,
        action: event.action,
        reason: event.reason,
        actorUserId: event.actorUserId,
        createdAt: event.createdAt,
        metadata: event.metadata,
      })),
    ];

    return events
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, 250)
      .map((event) => ({
        ...event,
        createdAt: event.createdAt.toISOString(),
      }));
  }
}
