import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CustomerRewardProgramme,
  CustomerRewardProgrammeVersion,
  CustomerStatus,
  OrderItemStatus,
  OrderStatus,
  Prisma,
  RewardBenefitType,
  RewardEntitlementStatus,
  RewardEventType,
  RewardProgrammeStatus,
  RewardProgressScope,
  RewardProgressStatus,
  RewardTriggerType,
  TaxInvoiceStatus,
} from '@prisma/client';
import { createHash } from 'crypto';
import type { CrmCheckoutAuthorize } from '../guards/crm-business-wide-scope.guard';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { CustomerLoyaltyService } from './customer-loyalty.service';
import { CustomerTiersService } from './customer-tiers.service';
import { CustomerSegmentsService } from './customer-segments.service';
import {
  CreateRewardProgrammeDto,
  DuplicateRewardProgrammeDto,
  UpdateRewardProgrammeDefinitionDto,
  UpdateRewardProgrammeDto,
} from '../dto/reward-programme.dto';

@Injectable()
export class CustomerRewardsProgrammeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loyaltyService: CustomerLoyaltyService,
    private readonly tiersService: CustomerTiersService,
    private readonly segmentsService: CustomerSegmentsService,
  ) {}

  private cleanText(value: unknown) {
    return String(value ?? '').trim();
  }

  private json(value: unknown): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value ?? {})) as Prisma.InputJsonValue;
  }

  private normalizeCode(value: string) {
    return this.cleanText(value)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
  }

  private createCode(name: string) {
    const normalized = this.normalizeCode(name);
    return normalized || `REWARD-${Date.now()}`;
  }

  private definitionFingerprint(value: Record<string, unknown>) {
    const stable = (input: unknown): unknown => {
      if (Array.isArray(input)) return input.map((item) => stable(item));
      if (input && typeof input === 'object') {
        return Object.fromEntries(
          Object.entries(input as Record<string, unknown>)
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([key, item]) => [key, stable(item)]),
        );
      }
      return input;
    };
    const normalized = JSON.stringify(stable(value));
    return createHash('sha256').update(normalized).digest('hex');
  }

  private defaultDefinition(dto: CreateRewardProgrammeDto) {
    const progressScope =
      dto.progressScope ?? RewardProgressScope.SHARED_ELIGIBLE_OUTLETS;

    return {
      triggerType: dto.triggerType,
      benefitType: dto.benefitType,
      progressScope,
      triggerConfig: dto.triggerConfig ?? {
        threshold: 1,
        basis: 'FINALIZED_SETTLED_INVOICE',
      },
      eligibilityConfig: dto.eligibilityConfig ?? {
        customerStatuses: ['ACTIVE'],
        requireCanonicalCustomer: true,
        requiredIdentifiers: ['PHONE_OR_EMAIL'],
        includedTags: [],
        excludedTags: [],
      },
      rewardConfig: dto.rewardConfig ?? { value: 1 },
      timingConfig: dto.timingConfig ?? {
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        timeWindows: [],
        blackoutDates: [],
        rewardExpiry: { mode: 'NEVER' },
        pointsExpiry: { mode: 'NEVER' },
      },
      limitsConfig: dto.limitsConfig ?? {
        maxRewardsPerInvoice: 1,
        maxRewardsPerCustomerPerDay: null,
        maxRewardsPerCustomerPerProgramme: null,
      },
      stackingConfig: dto.stackingConfig ?? {
        allowWithOtherRewards: false,
        allowWithItemDiscount: false,
        allowWithBillDiscount: false,
        earnOnRedeemedValue: false,
        rewardedValueCountsTowardProgress: false,
      },
      approvalConfig: dto.approvalConfig ?? {
        managerApprovalRequired: false,
        manualAwardAllowed: false,
        manualRedemptionAllowed: false,
      },
      scopeConfig: dto.scopeConfig ?? {
        outletMode: 'ALL',
        outletIds: [],
        targetMode: 'ALL_SALES',
        departmentIds: [],
        categoryIds: [],
        menuTypeIds: [],
        menuItemIds: [],
        excludedMenuItemIds: [],
      },
    };
  }

  private async createAudit(
    tx: Prisma.TransactionClient,
    args: {
      businessId: string;
      programmeId?: string | null;
      versionId?: string | null;
      customerId?: string | null;
      entitlementId?: string | null;
      actorUserId?: string | null;
      action: string;
      reason?: string | null;
      beforeState?: unknown;
      afterState?: unknown;
      metadata?: unknown;
    },
  ) {
    await tx.customerRewardAuditEvent.create({
      data: {
        businessId: args.businessId,
        programmeId: args.programmeId || null,
        versionId: args.versionId || null,
        customerId: args.customerId || null,
        entitlementId: args.entitlementId || null,
        actorUserId: args.actorUserId || null,
        action: args.action,
        reason: args.reason || null,
        beforeState:
          args.beforeState === undefined ? undefined : this.json(args.beforeState),
        afterState:
          args.afterState === undefined ? undefined : this.json(args.afterState),
        metadata:
          args.metadata === undefined ? undefined : this.json(args.metadata),
      },
    });
  }

  private async requireProgramme(
    businessId: string,
    programmeId: string,
    includeVersion = false,
  ) {
    const programme = await this.prisma.customerRewardProgramme.findFirst({
      where: { id: programmeId, businessId },
      include: includeVersion
        ? { versions: { orderBy: { versionNumber: 'desc' }, take: 1 } }
        : undefined,
    });

    if (!programme) {
      throw new NotFoundException('Reward programme not found.');
    }

    return programme;
  }

  private assertDraft(programme: CustomerRewardProgramme) {
    if (programme.status !== RewardProgrammeStatus.DRAFT) {
      throw new ConflictException({
        code: 'REWARD_PROGRAMME_IMMUTABLE_OUTSIDE_DRAFT',
        programmeStatus: programme.status,
        message:
          'Published programme definitions are immutable. Duplicate the programme to create a new governed draft before changing rules.',
      });
    }
  }

  private validateDates(startsAt?: string | null, endsAt?: string | null) {
    const start = startsAt ? new Date(startsAt) : null;
    const end = endsAt ? new Date(endsAt) : null;
    if (start && Number.isNaN(start.getTime())) {
      throw new BadRequestException('Programme start date is invalid.');
    }
    if (end && Number.isNaN(end.getTime())) {
      throw new BadRequestException('Programme end date is invalid.');
    }
    if (start && end && end <= start) {
      throw new BadRequestException(
        'Programme end date must be later than the start date.',
      );
    }
    return { start, end };
  }

  async capabilities() {
    return {
      stage: 'A4D2_REWARDS_RUNTIME_AND_TIERS',
      activationAvailable: true,
      activationReason:
        'Settlement-driven evaluation, reward entitlements, checkout reservation, and tier evaluation are installed.',
      supportedTriggers: Object.values(RewardTriggerType),
      activatableTriggers: [
        RewardTriggerType.SPEND,
        RewardTriggerType.VISIT,
        RewardTriggerType.QUANTITY,
        RewardTriggerType.ITEM_PURCHASE,
        RewardTriggerType.CATEGORY_PURCHASE,
        RewardTriggerType.DEPARTMENT_PURCHASE,
      ],
      supportedBenefits: Object.values(RewardBenefitType),
      activatableBenefits: [
        RewardBenefitType.POINTS,
        RewardBenefitType.BONUS_POINTS,
        RewardBenefitType.FREE_ITEM,
        RewardBenefitType.FREE_CATEGORY_ITEM,
        RewardBenefitType.PERCENT_DISCOUNT,
        RewardBenefitType.FIXED_DISCOUNT,
        RewardBenefitType.VOUCHER,
      ],
      supportedProgressScopes: Object.values(RewardProgressScope),
      customerCreationAuthority: 'CUSTOMER_CRM_ONLY',
      posCustomerMode: 'SEARCH_AND_SELECT_ONLY',
      evidenceAuthority: 'FINALIZED_SETTLED_INVOICE',
      checkoutRule: 'ONE_ADVANCED_REWARD_PER_ORDER',
    };
  }

  async list(businessId: string) {
    return this.prisma.customerRewardProgramme.findMany({
      where: { businessId },
      orderBy: [{ status: 'asc' }, { priority: 'asc' }, { createdAt: 'desc' }],
      include: {
        versions: { orderBy: { versionNumber: 'desc' }, take: 1 },
        _count: { select: { progress: true, entitlements: true } },
      },
    });
  }

  async get(businessId: string, programmeId: string) {
    const programme = await this.prisma.customerRewardProgramme.findFirst({
      where: { id: programmeId, businessId },
      include: {
        versions: { orderBy: { versionNumber: 'desc' } },
        _count: { select: { progress: true, entitlements: true, events: true } },
      },
    });
    if (!programme) throw new NotFoundException('Reward programme not found.');
    return programme;
  }

  async create(
    businessId: string,
    actorUserId: string,
    dto: CreateRewardProgrammeDto,
  ) {
    const name = this.cleanText(dto.name);
    if (!name) throw new BadRequestException('Programme name is required.');

    const code = this.normalizeCode(dto.code || '') || this.createCode(name);
    const { start, end } = this.validateDates(dto.startsAt, dto.endsAt);
    const definition = this.defaultDefinition(dto);
    const fingerprint = this.definitionFingerprint(definition);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const collision = await tx.customerRewardProgramme.findFirst({
        where: { businessId, code },
        select: { id: true },
      });
      if (collision) {
        throw new ConflictException({
          code: 'REWARD_PROGRAMME_CODE_EXISTS',
          message: 'A reward programme with this code already exists.',
        });
      }

      const programme = await tx.customerRewardProgramme.create({
        data: {
          businessId,
          code,
          name,
          description: this.cleanText(dto.description) || null,
          customerMessage: this.cleanText(dto.customerMessage) || null,
          priority: dto.priority ?? 100,
          startsAt: start,
          endsAt: end,
          status: RewardProgrammeStatus.DRAFT,
          currentVersionNumber: 1,
          createdByUserId: actorUserId,
          updatedByUserId: actorUserId,
        },
      });

      const version = await tx.customerRewardProgrammeVersion.create({
        data: {
          businessId,
          programmeId: programme.id,
          versionNumber: 1,
          triggerType: definition.triggerType,
          benefitType: definition.benefitType,
          progressScope: definition.progressScope,
          triggerConfig: this.json(definition.triggerConfig),
          eligibilityConfig: this.json(definition.eligibilityConfig),
          rewardConfig: this.json(definition.rewardConfig),
          timingConfig: this.json(definition.timingConfig),
          limitsConfig: this.json(definition.limitsConfig),
          stackingConfig: this.json(definition.stackingConfig),
          approvalConfig: this.json(definition.approvalConfig),
          scopeConfig: this.json(definition.scopeConfig),
          definitionFingerprint: fingerprint,
          isPublished: false,
          createdByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId: programme.id,
        versionId: version.id,
        actorUserId,
        action: 'REWARD_PROGRAMME_DRAFT_CREATED',
        afterState: { programme, version },
        metadata: {
          activationAvailable: true,
          architectureStage: 'A4D2_REWARDS_RUNTIME_AND_TIERS',
        },
      });

      return { programme, version };
    });
  }

  async updateIdentity(
    businessId: string,
    actorUserId: string,
    programmeId: string,
    dto: UpdateRewardProgrammeDto,
  ) {
    const current = await this.requireProgramme(businessId, programmeId);
    this.assertDraft(current);

    const name = dto.name === undefined ? current.name : this.cleanText(dto.name);
    if (!name) throw new BadRequestException('Programme name is required.');

    const startsAt =
      dto.startsAt === undefined
        ? current.startsAt?.toISOString() || null
        : dto.startsAt || null;
    const endsAt =
      dto.endsAt === undefined
        ? current.endsAt?.toISOString() || null
        : dto.endsAt || null;
    const dates = this.validateDates(startsAt, endsAt);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await tx.customerRewardProgramme.update({
        where: { id: current.id },
        data: {
          name,
          ...(dto.description !== undefined
            ? { description: this.cleanText(dto.description) || null }
            : {}),
          ...(dto.customerMessage !== undefined
            ? { customerMessage: this.cleanText(dto.customerMessage) || null }
            : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.startsAt !== undefined ? { startsAt: dates.start } : {}),
          ...(dto.endsAt !== undefined ? { endsAt: dates.end } : {}),
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId,
        actorUserId,
        action: 'REWARD_PROGRAMME_DRAFT_IDENTITY_UPDATED',
        beforeState: current,
        afterState: updated,
      });

      return updated;
    });
  }

  async updateDefinition(
    businessId: string,
    actorUserId: string,
    programmeId: string,
    dto: UpdateRewardProgrammeDefinitionDto,
  ) {
    const programme = await this.requireProgramme(businessId, programmeId, true);
    this.assertDraft(programme as CustomerRewardProgramme);

    const version = (programme as CustomerRewardProgramme & {
      versions: CustomerRewardProgrammeVersion[];
    }).versions[0];
    if (!version) throw new ConflictException('Draft programme version is missing.');
    if (version.isPublished) {
      throw new ConflictException('Published reward programme versions are immutable.');
    }

    const definition = {
      triggerType: dto.triggerType ?? version.triggerType,
      benefitType: dto.benefitType ?? version.benefitType,
      progressScope: dto.progressScope ?? version.progressScope,
      triggerConfig: dto.triggerConfig ?? version.triggerConfig,
      eligibilityConfig: dto.eligibilityConfig ?? version.eligibilityConfig,
      rewardConfig: dto.rewardConfig ?? version.rewardConfig,
      timingConfig: dto.timingConfig ?? version.timingConfig,
      limitsConfig: dto.limitsConfig ?? version.limitsConfig,
      stackingConfig: dto.stackingConfig ?? version.stackingConfig,
      approvalConfig: dto.approvalConfig ?? version.approvalConfig,
      scopeConfig: dto.scopeConfig ?? version.scopeConfig,
    };
    const fingerprint = this.definitionFingerprint(
      JSON.parse(JSON.stringify(definition)) as Record<string, unknown>,
    );

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await tx.customerRewardProgrammeVersion.update({
        where: { id: version.id },
        data: {
          triggerType: definition.triggerType,
          benefitType: definition.benefitType,
          progressScope: definition.progressScope,
          triggerConfig: this.json(definition.triggerConfig),
          eligibilityConfig: this.json(definition.eligibilityConfig),
          rewardConfig: this.json(definition.rewardConfig),
          timingConfig: this.json(definition.timingConfig),
          limitsConfig: this.json(definition.limitsConfig),
          stackingConfig: this.json(definition.stackingConfig),
          approvalConfig: this.json(definition.approvalConfig),
          scopeConfig: this.json(definition.scopeConfig),
          definitionFingerprint: fingerprint,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId,
        versionId: version.id,
        actorUserId,
        action: 'REWARD_PROGRAMME_DRAFT_DEFINITION_UPDATED',
        beforeState: version,
        afterState: updated,
      });

      return updated;
    });
  }

  async duplicate(
    businessId: string,
    actorUserId: string,
    programmeId: string,
    dto: DuplicateRewardProgrammeDto,
  ) {
    const source = await this.get(businessId, programmeId);
    const sourceVersion = source.versions[0];
    if (!sourceVersion) throw new ConflictException('Source programme has no version.');

    const baseName = this.cleanText(dto.name) || `${source.name} Copy`;
    const baseCode =
      this.normalizeCode(dto.code || '') || `${source.code}-COPY-${Date.now()}`.slice(0, 48);

    return this.create(businessId, actorUserId, {
      name: baseName,
      code: baseCode,
      description: source.description || undefined,
      customerMessage: source.customerMessage || undefined,
      priority: source.priority,
      startsAt: source.startsAt?.toISOString(),
      endsAt: source.endsAt?.toISOString(),
      triggerType: sourceVersion.triggerType,
      benefitType: sourceVersion.benefitType,
      progressScope: sourceVersion.progressScope,
      triggerConfig: JSON.parse(JSON.stringify(sourceVersion.triggerConfig)) as Record<string, unknown>,
      eligibilityConfig: JSON.parse(JSON.stringify(sourceVersion.eligibilityConfig)) as Record<string, unknown>,
      rewardConfig: JSON.parse(JSON.stringify(sourceVersion.rewardConfig)) as Record<string, unknown>,
      timingConfig: JSON.parse(JSON.stringify(sourceVersion.timingConfig)) as Record<string, unknown>,
      limitsConfig: JSON.parse(JSON.stringify(sourceVersion.limitsConfig)) as Record<string, unknown>,
      stackingConfig: JSON.parse(JSON.stringify(sourceVersion.stackingConfig)) as Record<string, unknown>,
      approvalConfig: JSON.parse(JSON.stringify(sourceVersion.approvalConfig)) as Record<string, unknown>,
      scopeConfig: JSON.parse(JSON.stringify(sourceVersion.scopeConfig)) as Record<string, unknown>,
    });
  }

  async archive(
    businessId: string,
    actorUserId: string,
    programmeId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (!cleanReason) throw new BadRequestException('Archive reason is required.');

    const current = await this.requireProgramme(businessId, programmeId);
    this.assertDraft(current);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await tx.customerRewardProgramme.update({
        where: { id: current.id },
        data: {
          status: RewardProgrammeStatus.ARCHIVED,
          archivedAt: new Date(),
          archivedByUserId: actorUserId,
          archiveReason: cleanReason,
          updatedByUserId: actorUserId,
        },
      });
      await this.createAudit(tx, {
        businessId,
        programmeId,
        actorUserId,
        action: 'REWARD_PROGRAMME_ARCHIVED',
        reason: cleanReason,
        beforeState: current,
        afterState: updated,
      });
      return updated;
    });
  }

  async audit(businessId: string, programmeId: string) {
    await this.requireProgramme(businessId, programmeId);
    return this.prisma.customerRewardAuditEvent.findMany({
      where: { businessId, programmeId },
      orderBy: { createdAt: 'desc' },
      take: 500,
    });
  }

  private record(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return value as Record<string, unknown>;
  }

  private stringArray(value: unknown) {
    if (!Array.isArray(value)) return [];
    return value
      .map((item) => this.cleanText(item))
      .filter(Boolean);
  }

  private positiveNumber(value: unknown, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
  }

  private async acquireLocks(
    tx: Prisma.TransactionClient,
    keys: string[],
  ) {
    for (const key of [...new Set(keys.filter(Boolean))].sort()) {
      await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
        WITH advisory_lock AS (
          SELECT pg_advisory_xact_lock(hashtext(${key}))
        )
        SELECT 1::int AS "acquired"
        FROM advisory_lock
      `);
    }
  }

  async catalogue(businessId: string) {
    const [outlets, departments, categories, menuTypes, menuItems, segments, tiers] =
      await Promise.all([
        this.prisma.outlet.findMany({
          where: { businessId, status: 'ACTIVE' },
          select: { id: true, name: true, code: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        }),
        this.prisma.productionDepartment.findMany({
          where: { businessId, isActive: true },
          select: { id: true, name: true, ticketType: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        }),
        this.prisma.menuCategory.findMany({
          where: { businessId, isActive: true },
          select: { id: true, name: true, departmentId: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        }),
        this.prisma.menuType.findMany({
          where: { businessId, isActive: true },
          select: { id: true, name: true, categoryId: true },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        }),
        this.prisma.menuItem.findMany({
          where: {
            businessId,
            isDeleted: false,
            isAvailable: true,
            showInPOS: true,
          },
          select: {
            id: true,
            name: true,
            price: true,
            categoryId: true,
            departmentId: true,
            typeId: true,
          },
          orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        }),
        this.prisma.customerSegment.findMany({
          where: { businessId, status: 'ACTIVE' },
          select: { id: true, name: true, type: true },
          orderBy: { name: 'asc' },
        }),
        this.prisma.customerLoyaltyTier.findMany({
          where: { businessId, isActive: true },
          select: { id: true, code: true, name: true, rank: true },
          orderBy: [{ rank: 'asc' }, { name: 'asc' }],
        }),
      ]);

    return {
      outlets,
      departments,
      categories,
      menuTypes,
      menuItems: menuItems.map((item) => ({
        ...item,
        price: item.price.toFixed(2),
      })),
      segments,
      tiers,
    };
  }

  private async validateDefinitionForActivation(
    tx: Prisma.TransactionClient,
    businessId: string,
    programme: CustomerRewardProgramme,
    version: CustomerRewardProgrammeVersion,
  ) {
    const activatableTriggers = new Set<RewardTriggerType>([
      RewardTriggerType.SPEND,
      RewardTriggerType.VISIT,
      RewardTriggerType.QUANTITY,
      RewardTriggerType.ITEM_PURCHASE,
      RewardTriggerType.CATEGORY_PURCHASE,
      RewardTriggerType.DEPARTMENT_PURCHASE,
    ]);

    const activatableBenefits = new Set<RewardBenefitType>([
      RewardBenefitType.POINTS,
      RewardBenefitType.BONUS_POINTS,
      RewardBenefitType.FREE_ITEM,
      RewardBenefitType.FREE_CATEGORY_ITEM,
      RewardBenefitType.PERCENT_DISCOUNT,
      RewardBenefitType.FIXED_DISCOUNT,
      RewardBenefitType.VOUCHER,
    ]);

    if (!activatableTriggers.has(version.triggerType)) {
      throw new BadRequestException({
        code: 'REWARD_TRIGGER_NOT_RUNTIME_READY',
        triggerType: version.triggerType,
        message:
          'This trigger may be drafted, but it cannot be activated by the current settlement evaluator.',
      });
    }

    if (!activatableBenefits.has(version.benefitType)) {
      throw new BadRequestException({
        code: 'REWARD_BENEFIT_NOT_RUNTIME_READY',
        benefitType: version.benefitType,
        message:
          'This benefit may be drafted, but it cannot be activated by the current checkout runtime.',
      });
    }

    const triggerConfig = this.record(version.triggerConfig);
    const rewardConfig = this.record(version.rewardConfig);
    const scopeConfig = this.record(version.scopeConfig);
    const eligibilityConfig = this.record(version.eligibilityConfig);

    const threshold = this.positiveNumber(triggerConfig.threshold);
    const rewardValue = this.positiveNumber(rewardConfig.value);
    if (!threshold) {
      throw new BadRequestException('Programme trigger threshold must be greater than zero.');
    }
    if (!rewardValue) {
      throw new BadRequestException('Programme reward value must be greater than zero.');
    }
    if (
      version.benefitType === RewardBenefitType.PERCENT_DISCOUNT &&
      rewardValue > 100
    ) {
      throw new BadRequestException(
        'Percentage discount rewards cannot exceed 100%.',
      );
    }

    const itemIds = this.stringArray(scopeConfig.menuItemIds);
    const categoryIds = this.stringArray(scopeConfig.categoryIds);
    const departmentIds = this.stringArray(scopeConfig.departmentIds);
    const rewardItemIds = this.stringArray(rewardConfig.menuItemIds);
    const rewardCategoryIds = this.stringArray(rewardConfig.categoryIds);
    const outletIds = this.stringArray(scopeConfig.outletIds);
    const segmentIds = this.stringArray(eligibilityConfig.segmentIds);

    if (
      version.triggerType === RewardTriggerType.ITEM_PURCHASE &&
      itemIds.length === 0
    ) {
      throw new BadRequestException(
        'Specific-item programmes require at least one menu item.',
      );
    }

    if (
      version.triggerType === RewardTriggerType.CATEGORY_PURCHASE &&
      categoryIds.length === 0
    ) {
      throw new BadRequestException(
        'Category programmes require at least one menu category.',
      );
    }

    if (
      version.triggerType === RewardTriggerType.DEPARTMENT_PURCHASE &&
      departmentIds.length === 0
    ) {
      throw new BadRequestException(
        'Department programmes require at least one production department.',
      );
    }

    if (
      version.benefitType === RewardBenefitType.FREE_ITEM &&
      rewardItemIds.length === 0
    ) {
      throw new BadRequestException(
        'Free-item rewards require at least one eligible menu item.',
      );
    }

    if (
      version.benefitType === RewardBenefitType.FREE_CATEGORY_ITEM &&
      rewardCategoryIds.length === 0
    ) {
      throw new BadRequestException(
        'Free-category rewards require at least one eligible category.',
      );
    }

    const [
      itemCount,
      categoryCount,
      departmentCount,
      rewardItemCount,
      rewardCategoryCount,
      outletCount,
      segmentCount,
    ] = await Promise.all([
      itemIds.length
        ? tx.menuItem.count({
            where: { businessId, id: { in: itemIds }, isDeleted: false },
          })
        : Promise.resolve(0),
      categoryIds.length
        ? tx.menuCategory.count({
            where: { businessId, id: { in: categoryIds }, isActive: true },
          })
        : Promise.resolve(0),
      departmentIds.length
        ? tx.productionDepartment.count({
            where: { businessId, id: { in: departmentIds }, isActive: true },
          })
        : Promise.resolve(0),
      rewardItemIds.length
        ? tx.menuItem.count({
            where: { businessId, id: { in: rewardItemIds }, isDeleted: false },
          })
        : Promise.resolve(0),
      rewardCategoryIds.length
        ? tx.menuCategory.count({
            where: {
              businessId,
              id: { in: rewardCategoryIds },
              isActive: true,
            },
          })
        : Promise.resolve(0),
      outletIds.length
        ? tx.outlet.count({
            where: { businessId, id: { in: outletIds }, status: 'ACTIVE' },
          })
        : Promise.resolve(0),
      segmentIds.length
        ? tx.customerSegment.count({
            where: { businessId, id: { in: segmentIds }, status: 'ACTIVE' },
          })
        : Promise.resolve(0),
    ]);

    if (itemCount !== itemIds.length) {
      throw new BadRequestException('One or more selected menu items are unavailable.');
    }
    if (categoryCount !== categoryIds.length) {
      throw new BadRequestException('One or more selected categories are unavailable.');
    }
    if (departmentCount !== departmentIds.length) {
      throw new BadRequestException('One or more selected departments are unavailable.');
    }
    if (rewardItemCount !== rewardItemIds.length) {
      throw new BadRequestException(
        'One or more selected reward menu items are unavailable.',
      );
    }
    if (rewardCategoryCount !== rewardCategoryIds.length) {
      throw new BadRequestException(
        'One or more selected reward categories are unavailable.',
      );
    }
    if (outletCount !== outletIds.length) {
      throw new BadRequestException('One or more selected outlets are unavailable.');
    }
    if (segmentCount !== segmentIds.length) {
      throw new BadRequestException('One or more selected customer segments are unavailable.');
    }

    if (
      programme.endsAt &&
      programme.endsAt.getTime() <= Date.now()
    ) {
      throw new BadRequestException(
        'An already-ended programme cannot be activated.',
      );
    }
  }

  async activate(
    businessId: string,
    actorUserId: string,
    programmeId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('Activation reason is required.');
    }

    const programme = await this.requireProgramme(businessId, programmeId, true);
    this.assertDraft(programme as CustomerRewardProgramme);

    const version = (programme as CustomerRewardProgramme & {
      versions: CustomerRewardProgrammeVersion[];
    }).versions[0];

    if (!version) {
      throw new ConflictException('Reward programme version is missing.');
    }

    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [
        `crm:reward-programme:${businessId}:${programmeId}`,
      ]);

      await this.validateDefinitionForActivation(
        tx,
        businessId,
        programme as CustomerRewardProgramme,
        version,
      );

      const now = new Date();
      const status =
        programme.startsAt && programme.startsAt > now
          ? RewardProgrammeStatus.SCHEDULED
          : RewardProgrammeStatus.ACTIVE;

      const published = await tx.customerRewardProgrammeVersion.update({
        where: { id: version.id },
        data: {
          isPublished: true,
          publishedAt: now,
          publishedByUserId: actorUserId,
        },
      });

      const updated = await tx.customerRewardProgramme.update({
        where: { id: programmeId },
        data: {
          status,
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId,
        versionId: version.id,
        actorUserId,
        action: 'REWARD_PROGRAMME_ACTIVATED',
        reason: cleanReason,
        beforeState: programme,
        afterState: { programme: updated, version: published },
        metadata: {
          evidenceAuthority: 'FINALIZED_SETTLED_INVOICE',
          checkoutRule: 'ONE_ADVANCED_REWARD_PER_ORDER',
        },
      });

      return {
        ...updated,
        versions: [published],
      };
    });
  }

  async pause(
    businessId: string,
    actorUserId: string,
    programmeId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('Pause reason is required.');
    }

    const current = await this.requireProgramme(businessId, programmeId);
    if (
      current.status !== RewardProgrammeStatus.ACTIVE &&
      current.status !== RewardProgrammeStatus.SCHEDULED
    ) {
      throw new ConflictException('Only active or scheduled programmes can be paused.');
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.customerRewardProgramme.update({
        where: { id: programmeId },
        data: {
          status: RewardProgrammeStatus.PAUSED,
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId,
        actorUserId,
        action: 'REWARD_PROGRAMME_PAUSED',
        reason: cleanReason,
        beforeState: current,
        afterState: updated,
      });

      return updated;
    });
  }

  async resume(
    businessId: string,
    actorUserId: string,
    programmeId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('Resume reason is required.');
    }

    const current = await this.requireProgramme(businessId, programmeId);
    if (current.status !== RewardProgrammeStatus.PAUSED) {
      throw new ConflictException('Only paused programmes can be resumed.');
    }

    if (current.endsAt && current.endsAt.getTime() <= Date.now()) {
      throw new ConflictException('An ended programme cannot be resumed.');
    }

    return this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const nextStatus =
        current.startsAt && current.startsAt > now
          ? RewardProgrammeStatus.SCHEDULED
          : RewardProgrammeStatus.ACTIVE;

      const updated = await tx.customerRewardProgramme.update({
        where: { id: programmeId },
        data: {
          status: nextStatus,
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId,
        actorUserId,
        action: 'REWARD_PROGRAMME_RESUMED',
        reason: cleanReason,
        beforeState: current,
        afterState: updated,
      });

      return updated;
    });
  }

  async end(
    businessId: string,
    actorUserId: string,
    programmeId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('End reason is required.');
    }

    const current = await this.requireProgramme(businessId, programmeId);
    if (
      current.status === RewardProgrammeStatus.ARCHIVED ||
      current.status === RewardProgrammeStatus.ENDED
    ) {
      return current;
    }

    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.customerRewardProgramme.update({
        where: { id: programmeId },
        data: {
          status: RewardProgrammeStatus.ENDED,
          endsAt: current.endsAt ?? new Date(),
          updatedByUserId: actorUserId,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId,
        actorUserId,
        action: 'REWARD_PROGRAMME_ENDED',
        reason: cleanReason,
        beforeState: current,
        afterState: updated,
      });

      return updated;
    });
  }

  private timingAllows(
    occurredAt: Date,
    programme: CustomerRewardProgramme,
    version: CustomerRewardProgrammeVersion,
  ) {
    if (programme.startsAt && occurredAt < programme.startsAt) return false;
    if (programme.endsAt && occurredAt > programme.endsAt) return false;

    const timing = this.record(version.timingConfig);
    const weekdays = Array.isArray(timing.weekdays)
      ? timing.weekdays.map((value) => Number(value)).filter(Number.isFinite)
      : [];

    const jsDay = occurredAt.getDay();
    const normalizedDay = jsDay === 0 ? 7 : jsDay;
    if (weekdays.length > 0 && !weekdays.includes(normalizedDay)) {
      return false;
    }

    const localDate = occurredAt.toISOString().slice(0, 10);
    const blackoutDates = this.stringArray(timing.blackoutDates);
    if (blackoutDates.includes(localDate)) return false;

    return true;
  }

  private async customerEligibilityAllows(
    tx: Prisma.TransactionClient,
    businessId: string,
    customer: {
      id: string;
      status: CustomerStatus;
      phone: string | null;
      email: string | null;
      tags: string[];
    },
    version: CustomerRewardProgrammeVersion,
  ) {
    if (customer.status !== CustomerStatus.ACTIVE) return false;

    const config = this.record(version.eligibilityConfig);
    const statuses = this.stringArray(config.customerStatuses);
    if (statuses.length > 0 && !statuses.includes(customer.status)) {
      return false;
    }

    const requiredIdentifiers = this.stringArray(config.requiredIdentifiers);
    if (
      requiredIdentifiers.includes('PHONE_OR_EMAIL') &&
      !customer.phone &&
      !customer.email
    ) {
      return false;
    }

    const includedTags = this.stringArray(config.includedTags);
    if (
      includedTags.length > 0 &&
      !includedTags.every((tag) => customer.tags.includes(tag))
    ) {
      return false;
    }

    const excludedTags = this.stringArray(config.excludedTags);
    if (excludedTags.some((tag) => customer.tags.includes(tag))) {
      return false;
    }

    const segmentIds = this.stringArray(config.segmentIds);
    if (segmentIds.length > 0) {
      const matchesSegment =
        await this.segmentsService.customerMatchesAnyInTransaction(
          tx,
          businessId,
          segmentIds,
          customer.id,
        );

      if (!matchesSegment) return false;
    }

    return true;
  }

  private eligibleItems(
    items: Array<{
      id: string;
      quantity: number;
      totalPrice: Prisma.Decimal;
      customerChargeAmount: Prisma.Decimal;
      chargeableQuantity: number;
      menuItemId: string | null;
      status: OrderItemStatus;
      menuItem: {
        id: string;
        categoryId: string;
        departmentId: string;
        typeId: string | null;
      } | null;
    }>,
    version: CustomerRewardProgrammeVersion,
  ) {
    const scope = this.record(version.scopeConfig);
    const excludedItemIds = new Set(this.stringArray(scope.excludedMenuItemIds));
    const itemIds = new Set(this.stringArray(scope.menuItemIds));
    const categoryIds = new Set(this.stringArray(scope.categoryIds));
    const departmentIds = new Set(this.stringArray(scope.departmentIds));
    const menuTypeIds = new Set(this.stringArray(scope.menuTypeIds));

    return items.filter((item) => {
      if (item.status === OrderItemStatus.CANCELLED) return false;
      if (item.menuItemId && excludedItemIds.has(item.menuItemId)) return false;
      if (!item.menuItem) return itemIds.size === 0 && categoryIds.size === 0 && departmentIds.size === 0 && menuTypeIds.size === 0;

      if (itemIds.size > 0 && !itemIds.has(item.menuItem.id)) return false;
      if (categoryIds.size > 0 && !categoryIds.has(item.menuItem.categoryId)) return false;
      if (departmentIds.size > 0 && !departmentIds.has(item.menuItem.departmentId)) return false;
      if (menuTypeIds.size > 0 && (!item.menuItem.typeId || !menuTypeIds.has(item.menuItem.typeId))) return false;
      return true;
    });
  }

  private triggerDelta(
    invoiceCustomerPayable: Prisma.Decimal,
    items: Array<{
      id: string;
      quantity: number;
      totalPrice: Prisma.Decimal;
      customerChargeAmount: Prisma.Decimal;
      chargeableQuantity: number;
      menuItemId: string | null;
      status: OrderItemStatus;
      menuItem: {
        id: string;
        categoryId: string;
        departmentId: string;
        typeId: string | null;
      } | null;
    }>,
    version: CustomerRewardProgrammeVersion,
  ) {
    const eligible = this.eligibleItems(items, version);

    if (version.triggerType === RewardTriggerType.SPEND) {
      const scope = this.record(version.scopeConfig);
      const hasTargetScope =
        this.stringArray(scope.menuItemIds).length > 0 ||
        this.stringArray(scope.categoryIds).length > 0 ||
        this.stringArray(scope.departmentIds).length > 0 ||
        this.stringArray(scope.menuTypeIds).length > 0;

      if (!hasTargetScope) return invoiceCustomerPayable;

      return eligible.reduce(
        (sum, item) => sum.plus(item.customerChargeAmount),
        new Prisma.Decimal(0),
      );
    }

    if (version.triggerType === RewardTriggerType.VISIT) {
      return new Prisma.Decimal(1);
    }

    if (
      version.triggerType === RewardTriggerType.QUANTITY ||
      version.triggerType === RewardTriggerType.ITEM_PURCHASE ||
      version.triggerType === RewardTriggerType.CATEGORY_PURCHASE ||
      version.triggerType === RewardTriggerType.DEPARTMENT_PURCHASE
    ) {
      return new Prisma.Decimal(
        eligible.reduce(
          (sum, item) => sum + Math.max(0, Number(item.chargeableQuantity || 0)),
          0,
        ),
      );
    }

    return new Prisma.Decimal(0);
  }

  private rewardExpiry(
    occurredAt: Date,
    version: CustomerRewardProgrammeVersion,
  ) {
    const timing = this.record(version.timingConfig);
    const expiry = this.record(timing.rewardExpiry);
    const mode = this.cleanText(expiry.mode).toUpperCase();

    if (mode === 'DAYS') {
      const days = Math.floor(this.positiveNumber(expiry.days));
      if (!days) return null;
      const value = new Date(occurredAt);
      value.setUTCDate(value.getUTCDate() + days);
      return value;
    }

    if (mode === 'DATE') {
      const value = new Date(this.cleanText(expiry.date));
      return Number.isNaN(value.getTime()) ? null : value;
    }

    return null;
  }

  private async issueEntitlement(
    tx: Prisma.TransactionClient,
    args: {
      businessId: string;
      customerId: string;
      programme: CustomerRewardProgramme;
      version: CustomerRewardProgrammeVersion;
      eventId: string;
      eventReferenceKey: string;
      invoiceId: string;
      index: number;
      actorUserId: string;
      occurredAt: Date;
    },
  ) {
    const rewardConfig = this.record(args.version.rewardConfig);
    const scopeConfig = this.record(args.version.scopeConfig);
    const value = this.positiveNumber(rewardConfig.value, 1);
    const entitlementCode =
      `${args.programme.code}-${args.invoiceId}-${args.index + 1}`.slice(0, 180);
    const sourceReferenceKey =
      `${args.eventReferenceKey}:entitlement:${args.index + 1}`;

    const baseData = {
      businessId: args.businessId,
      customerId: args.customerId,
      programmeId: args.programme.id,
      versionId: args.version.id,
      sourceEventId: args.eventId,
      entitlementCode,
      benefitType: args.version.benefitType,
      sourceReferenceKey,
      expiresAt: this.rewardExpiry(args.occurredAt, args.version),
      targetConfig: this.json({
        menuItemIds:
          this.stringArray(rewardConfig.menuItemIds).length > 0
            ? this.stringArray(rewardConfig.menuItemIds)
            : this.stringArray(scopeConfig.menuItemIds),
        categoryIds:
          this.stringArray(rewardConfig.categoryIds).length > 0
            ? this.stringArray(rewardConfig.categoryIds)
            : this.stringArray(scopeConfig.categoryIds),
        departmentIds: this.stringArray(scopeConfig.departmentIds),
        menuTypeIds: this.stringArray(scopeConfig.menuTypeIds),
      }),
      metadata: this.json({
        programmeCode: args.programme.code,
        programmeName: args.programme.name,
        versionNumber: args.version.versionNumber,
        settlementEvidence: args.invoiceId,
      }),
    };

    if (
      args.version.benefitType === RewardBenefitType.POINTS ||
      args.version.benefitType === RewardBenefitType.BONUS_POINTS
    ) {
      const multiplier = await this.tiersService.pointMultiplierForCustomerInTransaction(
        tx,
        args.businessId,
        args.customerId,
      );
      const points = Math.max(
        1,
        Math.floor(new Prisma.Decimal(value).mul(multiplier).toNumber()),
      );

      const entitlement = await tx.customerRewardEntitlement.create({
        data: {
          ...baseData,
          status: RewardEntitlementStatus.REDEEMED,
          quantity: 1,
          pointsValue: points,
          redeemedTaxInvoiceId: args.invoiceId,
          redeemedAt: args.occurredAt,
        },
      });

      await this.loyaltyService.creditRewardPointsInTransaction(
        tx,
        args.businessId,
        args.customerId,
        points,
        `reward-entitlement:${entitlement.id}:points`,
        args.invoiceId,
        args.actorUserId,
        {
          entitlementId: entitlement.id,
          programmeId: args.programme.id,
          programmeCode: args.programme.code,
          benefitType: args.version.benefitType,
          tierMultiplier: multiplier.toFixed(2),
          taxInvoiceId: args.invoiceId,
        },
      );

      await this.createAudit(tx, {
        businessId: args.businessId,
        programmeId: args.programme.id,
        versionId: args.version.id,
        customerId: args.customerId,
        entitlementId: entitlement.id,
        actorUserId: args.actorUserId,
        action: 'REWARD_POINTS_AUTO_APPLIED',
        afterState: entitlement,
      });

      return entitlement;
    }

    const entitlement = await tx.customerRewardEntitlement.create({
      data: {
        ...baseData,
        status: RewardEntitlementStatus.AVAILABLE,
        quantity:
          args.version.benefitType === RewardBenefitType.FREE_ITEM ||
          args.version.benefitType === RewardBenefitType.FREE_CATEGORY_ITEM
            ? Math.max(1, Math.floor(value))
            : 1,
        monetaryValue:
          args.version.benefitType === RewardBenefitType.FIXED_DISCOUNT ||
          args.version.benefitType === RewardBenefitType.VOUCHER
            ? new Prisma.Decimal(value)
            : null,
        percentageValue:
          args.version.benefitType === RewardBenefitType.PERCENT_DISCOUNT
            ? new Prisma.Decimal(value)
            : null,
      },
    });

    await this.createAudit(tx, {
      businessId: args.businessId,
      programmeId: args.programme.id,
      versionId: args.version.id,
      customerId: args.customerId,
      entitlementId: entitlement.id,
      actorUserId: args.actorUserId,
      action: 'REWARD_ENTITLEMENT_ISSUED',
      afterState: entitlement,
    });

    return entitlement;
  }

  async evaluateSettledInvoice(
    businessId: string,
    actorUserId: string,
    taxInvoiceId: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      await this.acquireLocks(tx, [
        `crm:reward-evaluator:${businessId}:${taxInvoiceId}`,
      ]);

      const invoice = await tx.taxInvoice.findFirst({
        where: { id: taxInvoiceId, businessId },
        include: {
          businessDay: true,
          items: {
            select: {
              orderItemId: true,
              quantity: true,
              treatedQuantity: true,
              customerChargeAmount: true,
            },
          },
          order: {
            include: {
              customer: true,
              items: {
                include: {
                  menuItem: {
                    select: {
                      id: true,
                      categoryId: true,
                      departmentId: true,
                      typeId: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

      if (!invoice) throw new NotFoundException('Tax invoice not found.');
      if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
        throw new ConflictException(
          'Reward evaluation requires a finalized tax invoice.',
        );
      }

      if (
        invoice.order.status !== OrderStatus.SETTLED &&
        invoice.order.status !== OrderStatus.COMPLETED
      ) {
        throw new ConflictException(
          'Reward evaluation requires a settled order.',
        );
      }

      const customer = invoice.order.customer;
      if (!customer || customer.status !== CustomerStatus.ACTIVE) {
        return {
          evaluated: false,
          reason: 'No active canonical customer is linked to this settlement.',
          programmes: [],
          entitlementsIssued: 0,
        };
      }

      const occurredAt = new Date();
      const outletId = invoice.businessDay?.outletId || null;
      const invoiceCustomerPayable = new Prisma.Decimal(
        invoice.customerPayableAmount ?? invoice.grandTotal,
      );
      const invoiceItemByOrderItemId = new Map(
        invoice.items
          .filter((item) => Boolean(item.orderItemId))
          .map((item) => [String(item.orderItemId), item] as const),
      );
      const rewardProgressItems = invoice.order.items.map((item) => {
        const invoiceItem = invoiceItemByOrderItemId.get(item.id);
        const treatedQuantity = Math.max(
          0,
          Number(invoiceItem?.treatedQuantity ?? 0),
        );

        return {
          ...item,
          customerChargeAmount: new Prisma.Decimal(
            invoiceItem?.customerChargeAmount ?? item.totalPrice,
          ),
          chargeableQuantity: Math.max(
            0,
            Number(invoiceItem?.quantity ?? item.quantity) - treatedQuantity,
          ),
        };
      });

      const programmes = await tx.customerRewardProgramme.findMany({
        where: {
          businessId,
          status: {
            in: [
              RewardProgrammeStatus.ACTIVE,
              RewardProgrammeStatus.SCHEDULED,
            ],
          },
        },
        orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
        include: {
          versions: {
            where: { isPublished: true },
            orderBy: { versionNumber: 'desc' },
            take: 1,
          },
        },
      });

      const results: Array<Record<string, unknown>> = [];
      let entitlementsIssued = 0;
      let rewardIssuedThisInvoice = false;
      let priorRewardAllowsStacking = true;

      for (const programme of programmes) {
        const version = programme.versions[0];
        if (!version) continue;
        if (!this.timingAllows(occurredAt, programme, version)) continue;

        const scope = this.record(version.scopeConfig);
        const outletMode = this.cleanText(scope.outletMode).toUpperCase();
        const outletIds = this.stringArray(scope.outletIds);
        if (
          outletMode === 'SELECTED' &&
          (!outletId || !outletIds.includes(outletId))
        ) {
          continue;
        }

        if (
          !(await this.customerEligibilityAllows(
            tx,
            businessId,
            customer,
            version,
          ))
        ) {
          continue;
        }

        const eventReferenceKey =
          `settled-invoice:${taxInvoiceId}:programme:${programme.id}:v${version.versionNumber}`;

        const existingEvent = await tx.customerRewardEvent.findUnique({
          where: {
            businessId_referenceKey: {
              businessId,
              referenceKey: eventReferenceKey,
            },
          },
        });

        if (existingEvent?.processedAt) {
          results.push({
            programmeId: programme.id,
            idempotent: true,
            rewardCount: 0,
          });
          continue;
        }

        const event =
          existingEvent ||
          (await tx.customerRewardEvent.create({
            data: {
              businessId,
              customerId: customer.id,
              programmeId: programme.id,
              eventType: RewardEventType.SETTLED_INVOICE,
              referenceKey: eventReferenceKey,
              taxInvoiceId,
              outletId,
              payload: this.json({
                invoiceCode: invoice.invoiceCode,
                invoiceNumber: invoice.invoiceNumber,
                grandTotal: invoice.grandTotal.toFixed(2),
                fiscalTotal: invoice.grandTotal.toFixed(2),
                customerRelief: new Prisma.Decimal(
                  invoice.customerReliefAmount ?? 0,
                ).toFixed(2),
                customerPayable: invoiceCustomerPayable.toFixed(2),
                orderId: invoice.orderId,
                orderStatus: invoice.order.status,
                evidence: 'FINALIZED_SETTLED_INVOICE',
              }),
              occurredAt,
            },
          }));

        const delta = this.triggerDelta(
          invoiceCustomerPayable,
          rewardProgressItems,
          version,
        );
        const triggerConfig = this.record(version.triggerConfig);
        const limitsConfig = this.record(version.limitsConfig);
        const threshold = new Prisma.Decimal(
          this.positiveNumber(triggerConfig.threshold, 1),
        );

        const scopeKey =
          version.progressScope === RewardProgressScope.PER_OUTLET && outletId
            ? `OUTLET:${outletId}`
            : 'BUSINESS';

        const existingProgress = await tx.customerRewardProgress.findUnique({
          where: {
            businessId_customerId_versionId_scopeKey_cycleKey: {
              businessId,
              customerId: customer.id,
              versionId: version.id,
              scopeKey,
              cycleKey: 'LIFETIME',
            },
          },
        });

        const beforeValue = new Prisma.Decimal(
          existingProgress?.progressValue ?? 0,
        );
        const totalValue = beforeValue.plus(delta);
        let rewardCount = totalValue.div(threshold).floor().toNumber();

        const perInvoiceLimit = Math.max(
          1,
          Math.floor(
            this.positiveNumber(limitsConfig.maxRewardsPerInvoice, 1),
          ),
        );
        rewardCount = Math.min(rewardCount, perInvoiceLimit);

        const maxPerProgrammeRaw = Number(
          limitsConfig.maxRewardsPerCustomerPerProgramme,
        );
        if (Number.isFinite(maxPerProgrammeRaw) && maxPerProgrammeRaw > 0) {
          const totalExisting = await tx.customerRewardEntitlement.count({
            where: {
              businessId,
              customerId: customer.id,
              programmeId: programme.id,
              status: {
                not: RewardEntitlementStatus.REVERSED,
              },
            },
          });
          rewardCount = Math.min(
            rewardCount,
            Math.max(0, Math.floor(maxPerProgrammeRaw) - totalExisting),
          );
        }

        const maxPerDayRaw = Number(limitsConfig.maxRewardsPerCustomerPerDay);
        if (Number.isFinite(maxPerDayRaw) && maxPerDayRaw > 0) {
          const dayStart = new Date(occurredAt);
          dayStart.setHours(0, 0, 0, 0);
          const dayEnd = new Date(dayStart);
          dayEnd.setDate(dayEnd.getDate() + 1);

          const dayExisting = await tx.customerRewardEntitlement.count({
            where: {
              businessId,
              customerId: customer.id,
              programmeId: programme.id,
              createdAt: { gte: dayStart, lt: dayEnd },
              status: { not: RewardEntitlementStatus.REVERSED },
            },
          });

          rewardCount = Math.min(
            rewardCount,
            Math.max(0, Math.floor(maxPerDayRaw) - dayExisting),
          );
        }

        const stackingConfig = this.record(version.stackingConfig);
        const currentAllowsStacking =
          stackingConfig.allowWithOtherRewards === true;

        if (
          rewardCount > 0 &&
          rewardIssuedThisInvoice &&
          (!priorRewardAllowsStacking || !currentAllowsStacking)
        ) {
          rewardCount = 0;
        }

        const remainingProgress =
          rewardCount > 0
            ? totalValue.minus(threshold.mul(rewardCount))
            : totalValue;

        await tx.customerRewardProgress.upsert({
          where: {
            businessId_customerId_versionId_scopeKey_cycleKey: {
              businessId,
              customerId: customer.id,
              versionId: version.id,
              scopeKey,
              cycleKey: 'LIFETIME',
            },
          },
          create: {
            businessId,
            customerId: customer.id,
            programmeId: programme.id,
            versionId: version.id,
            scopeKey,
            outletId:
              version.progressScope === RewardProgressScope.PER_OUTLET
                ? outletId
                : null,
            cycleKey: 'LIFETIME',
            progressValue: remainingProgress,
            goalValue: threshold,
            lastEventAt: occurredAt,
          },
          update: {
            progressValue: remainingProgress,
            goalValue: threshold,
            lastEventAt: occurredAt,
            status: RewardProgressStatus.ACTIVE,
          },
        });

        for (let index = 0; index < rewardCount; index++) {
          await this.issueEntitlement(tx, {
            businessId,
            customerId: customer.id,
            programme,
            version,
            eventId: event.id,
            eventReferenceKey,
            invoiceId: invoice.id,
            index,
            actorUserId,
            occurredAt,
          });
          entitlementsIssued += 1;
        }

        if (rewardCount > 0) {
          rewardIssuedThisInvoice = true;
          priorRewardAllowsStacking = currentAllowsStacking;
        }

        await tx.customerRewardEvent.update({
          where: { id: event.id },
          data: {
            processedAt: new Date(),
            payload: this.json({
              invoiceCode: invoice.invoiceCode,
              invoiceNumber: invoice.invoiceNumber,
              orderId: invoice.orderId,
              delta: delta.toFixed(2),
              threshold: threshold.toFixed(2),
              rewardCount,
              remainingProgress: remainingProgress.toFixed(2),
              evidence: 'FINALIZED_SETTLED_INVOICE',
            }),
          },
        });

        if (
          programme.status === RewardProgrammeStatus.SCHEDULED &&
          (!programme.startsAt || programme.startsAt <= occurredAt)
        ) {
          await tx.customerRewardProgramme.update({
            where: { id: programme.id },
            data: { status: RewardProgrammeStatus.ACTIVE },
          });
        }

        results.push({
          programmeId: programme.id,
          programmeCode: programme.code,
          delta: delta.toFixed(2),
          rewardCount,
          idempotent: false,
        });
      }

      const tierResult = await this.tiersService.recalculateCustomerInTransaction(
        tx,
        businessId,
        customer.id,
        actorUserId,
        'Settlement-driven tier qualification evaluation.',
      );

      return {
        evaluated: true,
        customerId: customer.id,
        taxInvoiceId,
        programmes: results,
        entitlementsIssued,
        tier: tierResult,
      };
    });
  }

  private async expireDueEntitlements(businessId: string) {
    const now = new Date();
    const due = await this.prisma.customerRewardEntitlement.findMany({
      where: {
        businessId,
        status: RewardEntitlementStatus.AVAILABLE,
        expiresAt: { lte: now },
      },
      select: { id: true, programmeId: true, versionId: true, customerId: true },
      orderBy: { id: 'asc' },
      take: 500,
    });

    if (due.length === 0) return 0;

    return this.prisma.$transaction(async (tx) => {
      let expiredCount = 0;
      for (const row of due) {
        await this.acquireLocks(tx, [`crm:reward-entitlement:${businessId}:${row.id}`]);
        const changed = await tx.customerRewardEntitlement.updateMany({
          where: { id: row.id, businessId, status: RewardEntitlementStatus.AVAILABLE, expiresAt: { lte: now } },
          data: { status: RewardEntitlementStatus.EXPIRED },
        });
        if (changed.count !== 1) continue;
        const updated = await tx.customerRewardEntitlement.findUniqueOrThrow({ where: { id: row.id } });
        expiredCount += 1;

        await this.createAudit(tx, {
          businessId,
          programmeId: row.programmeId,
          versionId: row.versionId,
          customerId: row.customerId,
          entitlementId: row.id,
          action: 'REWARD_ENTITLEMENT_EXPIRED',
          afterState: updated,
        });
      }
      return expiredCount;
    });
  }

  async customerProgress(
    businessId: string,
    customerId: string,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, businessId },
      select: { id: true },
    });

    if (!customer) {
      throw new NotFoundException('Customer not found.');
    }

    const rows = await this.prisma.customerRewardProgress.findMany({
      where: {
        businessId,
        customerId,
        status: {
          in: [RewardProgressStatus.ACTIVE, RewardProgressStatus.COMPLETED],
        },
      },
      include: {
        programme: {
          select: {
            id: true,
            code: true,
            name: true,
            status: true,
          },
        },
        version: {
          select: {
            id: true,
            versionNumber: true,
            triggerType: true,
            benefitType: true,
          },
        },
      },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
      take: 30,
    });

    return rows.map((row) => ({
      ...row,
      progressValue: row.progressValue.toFixed(2),
      goalValue: row.goalValue.toFixed(2),
    }));
  }

  async entitlementList(
    businessId: string,
    query: {
      status?: string;
      q?: string;
      customerId?: string;
      limit?: number;
    } = {},
  ) {
    await this.expireDueEntitlements(businessId);

    const status = Object.values(RewardEntitlementStatus).find(
      (value) => value === this.cleanText(query.status).toUpperCase(),
    );
    const q = this.cleanText(query.q);
    const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 250);

    const rows = await this.prisma.customerRewardEntitlement.findMany({
      where: {
        businessId,
        ...(status ? { status } : {}),
        ...(query.customerId ? { customerId: query.customerId } : {}),
        ...(q
          ? {
              OR: [
                { entitlementCode: { contains: q, mode: 'insensitive' } },
                { customer: { displayName: { contains: q, mode: 'insensitive' } } },
                { customer: { phone: { contains: q } } },
                { programme: { name: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        customer: {
          select: {
            id: true,
            customerNumber: true,
            displayName: true,
            phone: true,
            email: true,
          },
        },
        programme: {
          select: { id: true, code: true, name: true, status: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return rows.map((row) => ({
      ...row,
      quantity: row.quantity.toFixed(2),
      monetaryValue: row.monetaryValue?.toFixed(2) ?? null,
      percentageValue: row.percentageValue?.toFixed(2) ?? null,
    }));
  }

  async wallet(
    businessId: string,
    customerId: string,
    orderId?: string,
    authorize?: CrmCheckoutAuthorize,
  ) {
    if (!authorize) await this.expireDueEntitlements(businessId);
    return this.prisma.$transaction(async (tx) => {
    if (authorize) await authorize(tx, orderId || '', customerId);

    const customer = await tx.customer.findFirst({
      where: { id: customerId, businessId },
      select: {
        id: true,
        displayName: true,
        status: true,
      },
    });
    if (!customer) throw new NotFoundException('Customer not found.');

    const rows = await tx.customerRewardEntitlement.findMany({
      where: {
        businessId,
        customerId,
        ...(authorize ? { OR: [
          { status: RewardEntitlementStatus.AVAILABLE, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
          { status: RewardEntitlementStatus.RESERVED, reservedOrderId: orderId },
        ] } : { status: { in: [RewardEntitlementStatus.AVAILABLE, RewardEntitlementStatus.RESERVED] } }),
      },
      include: {
        programme: {
          select: { id: true, code: true, name: true, status: true },
        },
        version: {
          select: {
            id: true,
            versionNumber: true,
            stackingConfig: true,
          },
        },
      },
      orderBy: [{ expiresAt: 'asc' }, { createdAt: 'asc' }],
    });

    const items = rows.map((row) => ({
      ...(authorize ? { id: row.id, entitlementCode: row.entitlementCode, customerId: row.customerId, programmeId: row.programmeId, versionId: row.versionId, status: row.status, benefitType: row.benefitType, pointsValue: row.pointsValue, programme: row.programme, reservedOrderId: row.reservedOrderId, expiresAt: row.expiresAt, createdAt: row.createdAt } : row),
      quantity: row.quantity.toFixed(2),
      monetaryValue: row.monetaryValue?.toFixed(2) ?? null,
      percentageValue: row.percentageValue?.toFixed(2) ?? null,
    }));

    return {
      customer,
      items,
      activeReservation:
        items.find(
          (row) =>
            row.status === RewardEntitlementStatus.RESERVED &&
            (!orderId || row.reservedOrderId === orderId),
        ) || null,
    };
    });
  }

  private async rewardValueForOrder(
    tx: Prisma.TransactionClient,
    entitlement: {
      benefitType: RewardBenefitType;
      monetaryValue: Prisma.Decimal | null;
      percentageValue: Prisma.Decimal | null;
      quantity: Prisma.Decimal;
      targetConfig: Prisma.JsonValue | null;
    },
    order: {
      discountAmount: Prisma.Decimal;
      items: Array<{
        id: string;
        quantity: number;
        unitPrice: Prisma.Decimal;
        totalPrice: Prisma.Decimal;
        menuItemId: string | null;
        status: OrderItemStatus;
        menuItem: {
          id: string;
          categoryId: string;
        } | null;
      }>;
    },
  ) {
    const activeItems = order.items.filter(
      (item) => item.status !== OrderItemStatus.CANCELLED,
    );
    const subtotal = activeItems.reduce(
      (sum, item) => sum.plus(item.totalPrice),
      new Prisma.Decimal(0),
    );
    const payable = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      subtotal.minus(order.discountAmount),
    );

    if (
      entitlement.benefitType === RewardBenefitType.FIXED_DISCOUNT ||
      entitlement.benefitType === RewardBenefitType.VOUCHER
    ) {
      return {
        monetaryValue: Prisma.Decimal.min(
          entitlement.monetaryValue ?? new Prisma.Decimal(0),
          payable,
        ).toDecimalPlaces(2),
        target: null,
      };
    }

    if (entitlement.benefitType === RewardBenefitType.PERCENT_DISCOUNT) {
      const percent = Prisma.Decimal.min(
        Prisma.Decimal.max(
          entitlement.percentageValue ?? new Prisma.Decimal(0),
          new Prisma.Decimal(0),
        ),
        new Prisma.Decimal(100),
      );

      return {
        monetaryValue: payable.mul(percent).div(100).toDecimalPlaces(2),
        target: null,
      };
    }

    const target = this.record(entitlement.targetConfig);

    if (entitlement.benefitType === RewardBenefitType.FREE_ITEM) {
      const allowed = new Set(this.stringArray(target.menuItemIds));
      const eligible = activeItems
        .filter(
          (item) =>
            item.menuItemId &&
            allowed.has(item.menuItemId) &&
            item.quantity > 0,
        )
        .sort((left, right) => left.unitPrice.comparedTo(right.unitPrice));

      const selected = eligible[0];
      if (!selected) {
        throw new ConflictException({
          code: 'REWARD_FREE_ITEM_NOT_IN_ORDER',
          message:
            'Add an eligible reward item to the order before reserving this reward.',
        });
      }

      return {
        monetaryValue: Prisma.Decimal.min(
          selected.unitPrice.mul(
            Math.max(1, Math.floor(entitlement.quantity.toNumber())),
          ),
          selected.totalPrice,
        ).toDecimalPlaces(2),
        target: {
          orderItemId: selected.id,
          menuItemId: selected.menuItemId,
          quantity: 1,
        },
      };
    }

    if (entitlement.benefitType === RewardBenefitType.FREE_CATEGORY_ITEM) {
      const allowed = new Set(this.stringArray(target.categoryIds));
      const eligible = activeItems
        .filter(
          (item) =>
            item.menuItem &&
            allowed.has(item.menuItem.categoryId) &&
            item.quantity > 0,
        )
        .sort((left, right) => left.unitPrice.comparedTo(right.unitPrice));

      const selected = eligible[0];
      if (!selected) {
        throw new ConflictException({
          code: 'REWARD_FREE_CATEGORY_ITEM_NOT_IN_ORDER',
          message:
            'Add an eligible item from the reward category before reserving this reward.',
        });
      }

      return {
        monetaryValue: selected.unitPrice.toDecimalPlaces(2),
        target: {
          orderItemId: selected.id,
          menuItemId: selected.menuItemId,
          categoryId: selected.menuItem?.categoryId || null,
          quantity: 1,
        },
      };
    }

    throw new ConflictException({
      code: 'REWARD_BENEFIT_NOT_CHECKOUT_REDEEMABLE',
      benefitType: entitlement.benefitType,
      message: 'This reward is not redeemable through the current checkout runtime.',
    });
  }

  async reserveEntitlement(
    businessId: string,
    actorUserId: string,
    entitlementId: string,
    orderId: string,
    authorize?: CrmCheckoutAuthorize,
  ) {
    return this.prisma.$transaction(async (tx) => {
      if (authorize) await authorize(tx, orderId);
      // Use order-first locking before CRM account / entitlement advisory locks.
      await tx.$queryRaw(Prisma.sql`
        SELECT "id" FROM "Order"
        WHERE "id" = ${orderId} AND "businessId" = ${businessId}
        FOR UPDATE
      `);
      if (authorize) await authorize(tx, orderId);
      await tx.order.updateMany({ where: { id: orderId, businessId }, data: { updatedAt: new Date() } });
      await this.acquireLocks(tx, [
        `crm:reward-entitlement:${businessId}:${entitlementId}`,
        `crm:reward-order:${businessId}:${orderId}`,
      ]);

      const entitlement = await tx.customerRewardEntitlement.findFirst({
        where: { id: entitlementId, businessId },
        include: {
          programme: true,
          version: true,
        },
      });

      if (!entitlement) {
        throw new NotFoundException('Reward entitlement not found.');
      }

      if (
        entitlement.expiresAt &&
        entitlement.expiresAt.getTime() <= Date.now()
      ) {
        await tx.customerRewardEntitlement.update({
          where: { id: entitlement.id },
          data: { status: RewardEntitlementStatus.EXPIRED },
        });
        throw new ConflictException('This reward has expired.');
      }

      if (entitlement.status !== RewardEntitlementStatus.AVAILABLE) {
        throw new ConflictException('Only an available reward can be reserved.');
      }

      const order = await tx.order.findFirst({
        where: { id: orderId, businessId },
        include: {
          items: {
            include: {
              menuItem: {
                select: {
                  id: true,
                  categoryId: true,
                },
              },
            },
          },
          taxInvoice: true,
        },
      });

      if (!order) throw new NotFoundException('Order not found.');
      if (order.customerId !== entitlement.customerId) {
        throw new ConflictException({
          code: 'REWARD_ORDER_CUSTOMER_MISMATCH',
          message: 'The reward belongs to a different canonical customer.',
        });
      }
      if (
        order.status !== OrderStatus.OPEN &&
        order.status !== OrderStatus.SENT_TO_KITCHEN
      ) {
        throw new ConflictException(
          'Reward reservation must happen before bill finalization.',
        );
      }
      if (order.taxInvoice) {
        throw new ConflictException(
          'Reward reservation is not allowed after the tax invoice exists.',
        );
      }

      const reservationStacking = this.record(entitlement.version.stackingConfig);
      if (
        order.discountAmount.greaterThan(0) &&
        reservationStacking.allowWithBillDiscount !== true
      ) {
        throw new ConflictException({
          code: 'REWARD_BILL_DISCOUNT_STACKING_BLOCKED',
          message:
            'Remove the existing bill discount before reserving this reward. This programme does not allow bill-discount stacking.',
        });
      }

      const existingAdvanced = await tx.customerRewardEntitlement.findFirst({
        where: {
          businessId,
          reservedOrderId: orderId,
          status: RewardEntitlementStatus.RESERVED,
          id: { not: entitlement.id },
        },
        select: { id: true },
      });
      if (existingAdvanced) {
        throw new ConflictException({
          code: 'ONE_ADVANCED_REWARD_PER_ORDER',
          message:
            'Only one advanced reward can be reserved for an order in the current runtime.',
        });
      }

      const baseRedemption = await tx.customerLoyaltyRedemption.findFirst({
        where: {
          businessId,
          orderId,
          status: 'RESERVED',
        },
        select: { id: true },
      });

      if (baseRedemption) {
        throw new ConflictException({
          code: 'REWARD_STACKING_BLOCKED',
          message:
            'Cancel the reserved loyalty-points discount before reserving an advanced reward.',
        });
      }

      const value = await this.rewardValueForOrder(tx, entitlement, order);
      if (value.monetaryValue.lessThanOrEqualTo(0)) {
        throw new ConflictException('This reward has no redeemable value on the current order.');
      }

      const metadata = this.record(entitlement.metadata);
      const updated = await tx.customerRewardEntitlement.update({
        where: { id: entitlement.id },
        data: {
          status: RewardEntitlementStatus.RESERVED,
          reservedOrderId: orderId,
          reservedAt: new Date(),
          monetaryValue: value.monetaryValue,
          metadata: this.json({
            ...metadata,
            reservationTarget: value.target,
            reservedByUserId: actorUserId,
          }),
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId: entitlement.programmeId,
        versionId: entitlement.versionId,
        customerId: entitlement.customerId,
        entitlementId: entitlement.id,
        actorUserId,
        action: 'REWARD_ENTITLEMENT_RESERVED',
        beforeState: entitlement,
        afterState: updated,
        metadata: {
          orderId,
          monetaryValue: value.monetaryValue.toFixed(2),
          target: value.target,
        },
      });

      return {
        ...updated,
        monetaryValue: updated.monetaryValue?.toFixed(2) ?? null,
        percentageValue: updated.percentageValue?.toFixed(2) ?? null,
        quantity: updated.quantity.toFixed(2),
      };
    });
  }

  async cancelEntitlementReservation(
    businessId: string,
    actorUserId: string,
    entitlementId: string,
    reason: string,
    authorize?: CrmCheckoutAuthorize,
    expectedOrderId?: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('Cancellation reason is required.');
    }

    return this.prisma.$transaction(async (tx) => {
      if (authorize) {
        if (!expectedOrderId) throw new ConflictException('Checkout order is required.');
        await authorize(tx, expectedOrderId);
      }
      const reference = await tx.customerRewardEntitlement.findFirst({ where: { id: entitlementId, businessId }, select: { reservedOrderId: true } });
      if (!reference) throw new NotFoundException('Reward entitlement not found.');
      if (reference.reservedOrderId) {
        await tx.$queryRaw(Prisma.sql`
          SELECT "id" FROM "Order"
          WHERE "id" = ${reference.reservedOrderId} AND "businessId" = ${businessId}
          FOR UPDATE
        `);
        if (authorize) await authorize(tx, reference.reservedOrderId);
      }
      await this.acquireLocks(tx, [
        `crm:reward-entitlement:${businessId}:${entitlementId}`,
      ]);

      const entitlement = await tx.customerRewardEntitlement.findFirst({
        where: { id: entitlementId, businessId },
      });
      if (!entitlement) throw new NotFoundException('Reward entitlement not found.');
      if (entitlement.reservedOrderId !== reference.reservedOrderId) throw new ConflictException('Reward checkout changed. Refresh checkout.');
      if (authorize) {
        if (!expectedOrderId || expectedOrderId !== entitlement.reservedOrderId) throw new ConflictException('Reward is no longer reserved for this order. Refresh checkout.');
      }

      if (entitlement.status === RewardEntitlementStatus.AVAILABLE) {
        return entitlement;
      }
      if (entitlement.status !== RewardEntitlementStatus.RESERVED) {
        throw new ConflictException('Only a reserved reward can be released.');
      }

      if (!entitlement.reservedOrderId) throw new ConflictException('Reserved reward has no linked order.');
      const order = await tx.order.findFirst({ where: { id: entitlement.reservedOrderId, businessId }, select: { taxInvoice: { select: { id: true } } } });
      if (!order || order.taxInvoice) throw new ConflictException('Fiscal checkout locks this reward. Use the governed settlement or correction workflow.');
      const updated = await tx.customerRewardEntitlement.update({
        where: { id: entitlement.id },
        data: {
          status: RewardEntitlementStatus.AVAILABLE,
          reservedOrderId: null,
          reservedAt: null,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId: entitlement.programmeId,
        versionId: entitlement.versionId,
        customerId: entitlement.customerId,
        entitlementId: entitlement.id,
        actorUserId,
        action: 'REWARD_ENTITLEMENT_RESERVATION_CANCELLED',
        reason: cleanReason,
        beforeState: entitlement,
        afterState: updated,
      });

      return updated;
    });
  }

  // CRM-R2C: Release previously reserved advanced rewards inside the same
  // order-cancellation transaction. This does not create new CRM activity,
  // change invoice totals, or bypass reservation consistency checks.
  async cancelReservedEntitlementsForOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string | null | undefined,
    orderId: string,
    reason: string,
  ) {
    const reservations = await tx.customerRewardEntitlement.findMany({
      where: {
        businessId,
        reservedOrderId: orderId,
        status: RewardEntitlementStatus.RESERVED,
      },
      orderBy: { reservedAt: 'asc' },
    });

    let cancelledCount = 0;
    for (const entitlement of reservations) {
      await this.acquireLocks(tx, [`crm:reward-entitlement:${businessId}:${entitlement.id}`]);
      const changed = await tx.customerRewardEntitlement.updateMany({
        where: {
          id: entitlement.id,
          businessId,
          reservedOrderId: orderId,
          status: RewardEntitlementStatus.RESERVED,
        },
        data: {
          status: RewardEntitlementStatus.AVAILABLE,
          reservedOrderId: null,
          reservedAt: null,
        },
      });
      if (changed.count !== 1) continue;
      const updated = await tx.customerRewardEntitlement.findUniqueOrThrow({
        where: { id: entitlement.id },
      });
      await this.createAudit(tx, {
        businessId,
        programmeId: entitlement.programmeId,
        versionId: entitlement.versionId,
        customerId: entitlement.customerId,
        entitlementId: entitlement.id,
        actorUserId: actorUserId || null,
        action: 'REWARD_ENTITLEMENT_RESERVATION_CANCELLED',
        reason,
        beforeState: entitlement,
        afterState: updated,
        metadata: { orderId, source: 'ORDER_CANCELLATION' },
      });
      cancelledCount += 1;
    }
    return { cancelledCount };
  }

  async getReservedEntitlementForOrderInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    orderId: string,
  ) {
    return tx.customerRewardEntitlement.findFirst({
      where: {
        businessId,
        reservedOrderId: orderId,
        status: RewardEntitlementStatus.RESERVED,
      },
      orderBy: { reservedAt: 'desc' },
    });
  }

  async commitEntitlementInTransaction(
    tx: Prisma.TransactionClient,
    businessId: string,
    actorUserId: string,
    entitlementId: string,
    taxInvoiceId: string,
  ) {
    await this.acquireLocks(tx, [
      `crm:reward-entitlement:${businessId}:${entitlementId}`,
      `crm:reward-entitlement-invoice:${businessId}:${taxInvoiceId}`,
    ]);

    const entitlement = await tx.customerRewardEntitlement.findFirst({
      where: { id: entitlementId, businessId },
      include: {
        version: {
          select: { stackingConfig: true },
        },
      },
    });
    if (!entitlement) throw new NotFoundException('Reward entitlement not found.');

    if (entitlement.status === RewardEntitlementStatus.REDEEMED) {
      if (entitlement.redeemedTaxInvoiceId === taxInvoiceId) {
        return { committed: false, idempotent: true, entitlement };
      }
      throw new ConflictException(
        'This reward was already redeemed against another invoice.',
      );
    }

    if (entitlement.status !== RewardEntitlementStatus.RESERVED) {
      throw new ConflictException('Only a reserved reward can be committed.');
    }

    const invoice = await tx.taxInvoice.findFirst({
      where: { id: taxInvoiceId, businessId },
      include: { order: true },
    });
    if (!invoice) throw new NotFoundException('Tax invoice not found.');
    if (invoice.order.status === OrderStatus.CANCELLED) throw new ConflictException('Cancelled orders cannot commit rewards.');
    if (invoice.status !== TaxInvoiceStatus.FINALIZED) {
      throw new ConflictException('Reward redemption requires a finalized invoice.');
    }
    if (invoice.orderId !== entitlement.reservedOrderId) {
      throw new ConflictException('Reward reservation does not belong to this invoice order.');
    }
    if (invoice.order.customerId !== entitlement.customerId) {
      throw new ConflictException('Reward customer does not match the invoice customer.');
    }

    const commitStacking = this.record(entitlement.version.stackingConfig);
    const rewardValue = new Prisma.Decimal(entitlement.monetaryValue ?? 0);
    const otherInvoiceDiscount = Prisma.Decimal.max(
      new Prisma.Decimal(0),
      invoice.discountAmount.minus(rewardValue),
    );
    if (
      otherInvoiceDiscount.greaterThan(new Prisma.Decimal('0.009')) &&
      commitStacking.allowWithBillDiscount !== true
    ) {
      throw new ConflictException({
        code: 'REWARD_BILL_DISCOUNT_STACKING_BLOCKED',
        message:
          'The final invoice contains another bill discount that this reward is not allowed to stack with.',
      });
    }

    const updated = await tx.customerRewardEntitlement.update({
      where: { id: entitlement.id },
      data: {
        status: RewardEntitlementStatus.REDEEMED,
        redeemedTaxInvoiceId: taxInvoiceId,
        redeemedAt: new Date(),
        reservedOrderId: null,
      },
    });

    await this.createAudit(tx, {
      businessId,
      programmeId: entitlement.programmeId,
      versionId: entitlement.versionId,
      customerId: entitlement.customerId,
      entitlementId: entitlement.id,
      actorUserId,
      action: 'REWARD_ENTITLEMENT_REDEEMED',
      beforeState: entitlement,
      afterState: updated,
      metadata: { taxInvoiceId },
    });

    return { committed: true, idempotent: false, entitlement: updated };
  }

  async revokeEntitlement(
    businessId: string,
    actorUserId: string,
    entitlementId: string,
    reason: string,
  ) {
    const cleanReason = this.cleanText(reason);
    if (cleanReason.length < 3) {
      throw new BadRequestException('Revoke reason is required.');
    }

    return this.prisma.$transaction(async (tx) => {
      const reference = await tx.customerRewardEntitlement.findFirst({ where: { id: entitlementId, businessId }, select: { reservedOrderId: true } });
      if (!reference) throw new NotFoundException('Reward entitlement not found.');
      if (reference.reservedOrderId) {
        await tx.$queryRaw(Prisma.sql`
          SELECT "id" FROM "Order"
          WHERE "id" = ${reference.reservedOrderId} AND "businessId" = ${businessId}
          FOR UPDATE
        `);
      }
      await this.acquireLocks(tx, [`crm:reward-entitlement:${businessId}:${entitlementId}`]);
      const current = await tx.customerRewardEntitlement.findFirst({
        where: { id: entitlementId, businessId },
      });
      if (!current) throw new NotFoundException('Reward entitlement not found.');
      if (current.reservedOrderId !== reference.reservedOrderId) throw new ConflictException('Reward checkout changed. Refresh before revoking.');
      if (current.reservedOrderId) {
        const order = await tx.order.findFirst({ where: { id: current.reservedOrderId, businessId }, select: { taxInvoice: { select: { id: true } } } });
        if (!order || order.taxInvoice) throw new ConflictException('Fiscal checkout locks this reward. Use the governed correction workflow.');
      }
      if (
        current.status === RewardEntitlementStatus.REDEEMED ||
        current.status === RewardEntitlementStatus.REVERSED
      ) {
        throw new ConflictException(
          'Redeemed or reversed rewards cannot be revoked through this action.',
        );
      }

      const updated = await tx.customerRewardEntitlement.update({
        where: { id: current.id },
        data: {
          status: RewardEntitlementStatus.CANCELLED,
          cancelledAt: new Date(),
          reservedOrderId: null,
        },
      });

      await this.createAudit(tx, {
        businessId,
        programmeId: current.programmeId,
        versionId: current.versionId,
        customerId: current.customerId,
        entitlementId: current.id,
        actorUserId,
        action: 'REWARD_ENTITLEMENT_REVOKED',
        reason: cleanReason,
        beforeState: current,
        afterState: updated,
      });

      return updated;
    });
  }

  async reconcileRecent(
    businessId: string,
    actorUserId: string,
    limit = 100,
  ) {
    const invoices = await this.prisma.taxInvoice.findMany({
      where: {
        businessId,
        status: TaxInvoiceStatus.FINALIZED,
        order: {
          customerId: { not: null },
          status: { in: [OrderStatus.SETTLED, OrderStatus.COMPLETED] },
        },
      },
      select: { id: true },
      orderBy: { finalizedAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 250),
    });

    let evaluated = 0;
    let issued = 0;
    const warnings: Array<{ taxInvoiceId: string; message: string }> = [];

    for (const invoice of invoices) {
      try {
        const result = await this.evaluateSettledInvoice(
          businessId,
          actorUserId,
          invoice.id,
        );
        evaluated += 1;
        issued += Number(result.entitlementsIssued || 0);
      } catch (error) {
        warnings.push({
          taxInvoiceId: invoice.id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    return {
      scanned: invoices.length,
      evaluated,
      entitlementsIssued: issued,
      warnings: warnings.slice(0, 25),
    };
  }

}
