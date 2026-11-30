import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../../../database/prisma/prisma.service';
import { MenuService } from '../../menu/services/menu.service';
import {
  ApplyRecipeCostingExchangeDto,
  CreateRecipeCostingRecipeDto,
  CreateRecipeCostingVersionDto,
  DeactivateRecipeManualCostOverrideDto,
  RecipeCostingActionDto,
  RecipeCostingActivateDto,
  RecipeCostingApproveDto,
  RecipeCostingIngredientDto,
  RecipeCostingRecipeActionDto,
  RecipeCostPreviewQueryDto,
  RunRecipeCostAnalysisDto,
  SaveRecipeCostingExchangeDraftDto,
  UpsertRecipeManualCostOverrideDto,
  UpdateRecipeCostingVersionDto,
  UpdateRecipeCostingPolicyDto,
} from '../dto/recipe-costing.dto';

type Actor = {
  userId: string;
  role: string;
  businessId: string;
  email?: string | null;
};

type RecipeApprovalMode = 'PERMISSION_ONLY' | 'INDEPENDENT_APPROVAL';

type RecipeApprovalPolicyView = {
  approvalMode: RecipeApprovalMode;
  recordVersion: number;
  configured: boolean;
  updatedByUserId: string | null;
  updatedAt: Date | null;
};

type RecipeRow = {
  id: string;
  businessId: string;
  menuItemId: string;
  recipeCode: string;
  name: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  currentVersionNo: number | null;
  recordVersion: number;
  createdByUserId: string | null;
  archivedAt: Date | null;
  archivedByUserId: string | null;
  archiveReason: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type RecipeLookupRow = Pick<
  RecipeRow,
  'id' | 'menuItemId' | 'recipeCode' | 'name' | 'status'
> & {
  internalLabel: string;
};

type VersionRow = {
  id: string;
  businessId: string;
  recipeId: string;
  versionNo: number;
  scope: 'BUSINESS' | 'OUTLET';
  outletId: string | null;
  outletVersionNo: number | null;
  sourceVersionId: string | null;
  sourceOutletId: string | null;
  exchangeDraftId: string | null;
  destinationMenuItemId: string | null;
  outletProfileMode: 'FOLLOW_BUSINESS_STANDARD' | 'PINNED_VERSION' | 'OUTLET_VARIANT' | null;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETIRED' | 'CANCELLED';
  outputQuantity: Prisma.Decimal;
  outputUnitId: string | null;
  outputUnitLabel: string | null;
  portionCount: Prisma.Decimal;
  preparationLossPercent: Prisma.Decimal;
  notes: string | null;
  recordVersion: number;
  createdByUserId: string | null;
  submittedAt: Date | null;
  submittedByUserId: string | null;
  lastEditedByUserId: string | null;
  approvedAt: Date | null;
  approvedByUserId: string | null;
  decisionReason: string | null;
  scheduledEffectiveDate: Date | null;
  effectiveFrom: Date | null;
  effectiveTo: Date | null;
  scheduledEffectiveAt: Date | null;
  effectiveFromAt: Date | null;
  effectiveToAt: Date | null;
  activationAttemptCount: number;
  activationLastAttemptAt: Date | null;
  activationError: string | null;
  activatedAt: Date | null;
  activatedByUserId: string | null;
  cancelledAt: Date | null;
  cancelledByUserId: string | null;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
};

type IngredientRow = {
  id: string;
  businessId: string;
  recipeVersionId: string;
  componentType: 'INVENTORY_ITEM' | 'SUB_RECIPE';
  inventoryItemId: string | null;
  subRecipeId: string | null;
  subRecipeVersionId: string | null;
  subRecipeVersionNo?: number | null;
  sourceComponentId?: string | null;
  sourceInventoryItemId?: string | null;
  sourceSubRecipeId?: string | null;
  sourceSubRecipeVersionId?: string | null;
  mappingConversionFactor?: Prisma.Decimal;
  yieldPercent?: Prisma.Decimal;
  mappingConfirmed?: boolean;
  quantity: Prisma.Decimal;
  unitId: string | null;
  unitLabel: string | null;
  wastePercent: Prisma.Decimal;
  sortOrder: number;
  note: string | null;
};

type RecipeCostScope = 'BUSINESS' | 'OUTLET';

type RecipeCostSource =
  | 'WEIGHTED_INVENTORY_COST'
  | 'LATEST_APPROVED_PURCHASE'
  | 'STANDARD_COST'
  | 'MANUAL_CONTROLLED_FALLBACK';

type CostSourceAttempt = {
  source: RecipeCostSource;
  available: boolean;
  reason: string;
  unitCost?: string | null;
  basisAt?: string | null;
  referenceId?: string | null;
  referenceLabel?: string | null;
};

type CostLine = {
  inventoryItemId: string;
  inventoryItemName: string;
  stockUnitId: string;
  stockUnitValue: string;
  quantity: string;
  replacementUnitCost: string | null;
  totalCost: string | null;
  costSource: RecipeCostSource | null;
  sourceBasisAt: string | null;
  sourceReferenceId: string | null;
  sourceReferenceLabel: string | null;
  fallbackDepth: number | null;
  attempts: CostSourceAttempt[];
  diagnostic: string | null;
};

type CostScopeView = {
  scope: RecipeCostScope;
  outletId: string | null;
  outletName: string | null;
  label: string;
};

type ResolvedUnitCost = {
  cost: Prisma.Decimal | null;
  source: RecipeCostSource | null;
  itemName: string;
  stockUnitId: string;
  stockUnitValue: string;
  basisAt: Date | null;
  referenceId: string | null;
  referenceLabel: string | null;
  fallbackDepth: number | null;
  attempts: CostSourceAttempt[];
  diagnostic: string | null;
};

@Injectable()
export class RecipeCostingService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecipeCostingService.name);
  private activationTimer: ReturnType<typeof setInterval> | null = null;
  private activationReconciliationRunning = false;
  private readonly activationReconciliationIntervalMs = 15_000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly menuService: MenuService,
  ) {}

  async onModuleInit() {
    await this.reconcileDueScheduledVersions('STARTUP');
    this.activationTimer = setInterval(() => {
      void this.reconcileDueScheduledVersions('TIMER');
    }, this.activationReconciliationIntervalMs);
    this.activationTimer.unref?.();
  }

  onModuleDestroy() {
    if (this.activationTimer) {
      clearInterval(this.activationTimer);
      this.activationTimer = null;
    }
  }

  private decimal(value: Prisma.Decimal | number | string | null | undefined) {
    return new Prisma.Decimal(value ?? 0);
  }

  private clean(value: unknown) {
    const normalized = String(value ?? '').trim();
    return normalized || null;
  }

  private json(value: unknown) {
    return JSON.stringify(value, (_key, current) => {
      if (current instanceof Prisma.Decimal) return current.toString();
      if (typeof current === 'bigint') return current.toString();
      return current;
    });
  }

  private dateOnly(value: string) {
    const normalized = String(value ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
      throw new BadRequestException('A valid effective date is required');
    }
    return normalized;
  }

  private timeOnly(value: string) {
    const normalized = String(value ?? '').trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(normalized)) {
      throw new BadRequestException('A valid effective time in HH:mm format is required');
    }
    return normalized;
  }

  private timestampValue(value: Date | string | null | undefined) {
    if (!value) return null;
    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(parsed.getTime())) return null;
    return parsed.toISOString();
  }

  private dateValue(value: Date | string | null | undefined) {
    if (!value) return '';
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return String(value).slice(0, 10);
  }

  private async ensureRecipeWritable(businessId: string, recipeId: string) {
    const recipe = await this.recipe(businessId, recipeId);
    if (recipe.status === 'ARCHIVED') {
      throw new ConflictException('Archived recipes must be restored before they can be changed');
    }
    return recipe;
  }

  private async lockMenuItemLifecycleTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    menuItemId: string,
  ) {
    await tx.$executeRaw(Prisma.sql`
      SELECT pg_advisory_xact_lock(
        hashtext(${`menu-item:lifecycle:${businessId}:${menuItemId}`})
      )
    `);
  }

  private async assertLinkedMenuItemOperationalTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    menuItemId: string,
    actionLabel: string,
  ) {
    const rows = await tx.$queryRaw<Array<{
      id: string;
      name: string;
      isDeleted: boolean;
    }>>(Prisma.sql`
      SELECT "id", "name", "isDeleted"
      FROM "MenuItem"
      WHERE "businessId" = ${businessId}
        AND "id" = ${menuItemId}
      LIMIT 1
    `);
    const menuItem = rows[0];
    if (!menuItem) {
      throw new ConflictException(
        'The linked Menu item no longer exists. Recipe operations are blocked until the catalog relationship is repaired.',
      );
    }
    if (menuItem.isDeleted) {
      throw new ConflictException(
        `Restore linked Menu item "${menuItem.name}" from Menu Trash before ${actionLabel}.`,
      );
    }
    return menuItem;
  }

  private async lockRecipeTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    recipeId: string,
  ) {
    await tx.$executeRaw(Prisma.sql`
      SELECT pg_advisory_xact_lock(
        hashtext(${`SOFTZENO:RECIPE:${businessId}:${recipeId}`})
      )
    `);
  }

  private async businessCalendarDateTx(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{
      businessDate: string;
      localCalendarDate: string;
      timezone: string;
      cutoffTime: string;
      source: string;
    }>>(Prisma.sql`
      WITH outlet_authority AS (
        SELECT
          o."id" AS "outletId",
          COALESCE(NULLIF(BTRIM(o."timezone"), ''), 'UTC') AS timezone,
          COALESCE(NULLIF(BTRIM(o."defaultCutoffTime"), ''), '00:00') AS "cutoffTime"
        FROM "Outlet" o
        WHERE o."businessId" = ${businessId}
          AND o."status" = 'ACTIVE'
        ORDER BY o."isDefault" DESC, o."sortOrder" ASC, o."createdAt" ASC
        LIMIT 1
      ),
      authority AS (
        SELECT
          COALESCE((SELECT "outletId" FROM outlet_authority), NULL) AS "outletId",
          COALESCE((SELECT timezone FROM outlet_authority), 'UTC') AS timezone,
          COALESCE((SELECT "cutoffTime" FROM outlet_authority), '00:00') AS "cutoffTime"
      ),
      open_business_day AS (
        SELECT
          to_char(bd."businessDate", 'YYYY-MM-DD') AS "businessDate",
          COALESCE(NULLIF(BTRIM(bd."timezone"), ''), authority.timezone) AS timezone,
          COALESCE(NULLIF(BTRIM(bd."cutoffTime"), ''), authority."cutoffTime") AS "cutoffTime"
        FROM "BusinessDay" bd
        CROSS JOIN authority
        WHERE bd."businessId" = ${businessId}
          AND bd."status" IN ('OPEN', 'CLOSING')
          AND (
            (authority."outletId" IS NOT NULL AND bd."outletId" = authority."outletId")
            OR (authority."outletId" IS NULL AND bd."outletId" IS NULL)
          )
        ORDER BY bd."businessDate" DESC, bd."openedAt" DESC
        LIMIT 1
      )
      SELECT
        COALESCE(
          (SELECT "businessDate" FROM open_business_day),
          to_char(CURRENT_TIMESTAMP AT TIME ZONE authority.timezone, 'YYYY-MM-DD')
        ) AS "businessDate",
        to_char(
          CURRENT_TIMESTAMP AT TIME ZONE COALESCE(
            (SELECT timezone FROM open_business_day),
            authority.timezone
          ),
          'YYYY-MM-DD'
        ) AS "localCalendarDate",
        COALESCE(
          (SELECT timezone FROM open_business_day),
          authority.timezone
        ) AS timezone,
        COALESCE(
          (SELECT "cutoffTime" FROM open_business_day),
          authority."cutoffTime"
        ) AS "cutoffTime",
        CASE
          WHEN EXISTS (SELECT 1 FROM open_business_day) THEN 'BUSINESS_DAY'
          ELSE 'OUTLET_CALENDAR'
        END AS source
      FROM authority
    `);
    const businessDate = String(rows[0]?.businessDate ?? '').slice(0, 10);
    const localCalendarDate = String(rows[0]?.localCalendarDate ?? '').slice(0, 10);
    const timezone = String(rows[0]?.timezone ?? 'UTC').trim() || 'UTC';
    const cutoffTime = this.timeOnly(String(rows[0]?.cutoffTime ?? '00:00').slice(0, 5));
    const source = String(rows[0]?.source ?? 'OUTLET_CALENDAR');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(businessDate)) {
      throw new ConflictException('Business calendar date authority is unavailable');
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(localCalendarDate)) {
      throw new ConflictException('Business local calendar date authority is unavailable');
    }
    return { businessDate, localCalendarDate, timezone, cutoffTime, source };
  }

  private async resolveLocalInstantTx(
    tx: Prisma.TransactionClient,
    localDate: string,
    localTime: string,
    timezone: string,
  ) {
    const date = this.dateOnly(localDate);
    const time = this.timeOnly(localTime);
    const timezoneRows = await tx.$queryRaw<Array<{ timezoneValid: boolean }>>(Prisma.sql`
      SELECT EXISTS (
        SELECT 1
        FROM pg_timezone_names
        WHERE name = ${timezone}
      ) AS "timezoneValid"
    `);
    if (!timezoneRows[0]?.timezoneValid) {
      throw new ConflictException(`Business timezone authority "${timezone}" is invalid`);
    }

    const rows = await tx.$queryRaw<Array<{
      instant: Date;
      roundTrip: string;
      matchingInstantCount: number;
    }>>(Prisma.sql`
      WITH resolved AS (
        SELECT
          ((CAST(${`${date} ${time}`} AS timestamp)) AT TIME ZONE ${timezone}) AS instant
      )
      SELECT
        resolved.instant,
        to_char(
          resolved.instant AT TIME ZONE ${timezone},
          'YYYY-MM-DD HH24:MI'
        ) AS "roundTrip",
        (
          SELECT COUNT(*)::int
          FROM generate_series(-180, 180, 1) minute_offset
          WHERE to_char(
            (resolved.instant + make_interval(mins => minute_offset)) AT TIME ZONE ${timezone},
            'YYYY-MM-DD HH24:MI'
          ) = ${`${date} ${time}`}
        ) AS "matchingInstantCount"
      FROM resolved
    `);
    const resolved = rows[0];
    if (!resolved?.instant) {
      throw new ConflictException('Exact effective-time authority could not be resolved');
    }
    if (String(resolved.roundTrip ?? '') !== `${date} ${time}`) {
      throw new BadRequestException(
        `The selected local time ${date} ${time} does not exist in ${timezone}`,
      );
    }
    if (Number(resolved.matchingInstantCount ?? 0) > 1) {
      throw new BadRequestException(
        `The selected local time ${date} ${time} is ambiguous in ${timezone}. Choose a different time outside the timezone transition window.`,
      );
    }
    return resolved.instant;
  }

  private retryDelayMs(attemptCount: number) {
    const attempt = Math.max(1, Number(attemptCount || 1));
    return Math.min(15 * 60_000, 60_000 * attempt);
  }

  private activationErrorMessage(error: unknown) {
    const raw = error instanceof Error ? error.message : String(error ?? 'Automatic activation failed');
    return raw.trim().slice(0, 1000) || 'Automatic activation failed';
  }

  private async nextRecipeCode(
    tx: Prisma.TransactionClient,
    businessId: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ allocated: number }>>(Prisma.sql`
      INSERT INTO "RecipeCostingSequence"
        ("id","businessId","documentType","scopeKey","nextNumber","createdAt","updatedAt")
      VALUES
        (${randomUUID()}, ${businessId}, 'RECIPE', 'GLOBAL', 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("businessId","documentType","scopeKey")
      DO UPDATE SET
        "nextNumber" = "RecipeCostingSequence"."nextNumber" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      RETURNING ("nextNumber" - 1) AS allocated
    `);
    const allocated = rows[0]?.allocated ?? 1;
    return `RCP-${String(allocated).padStart(6, '0')}`;
  }

  private async recipe(businessId: string, id: string) {
    const rows = await this.prisma.$queryRaw<RecipeRow[]>(Prisma.sql`
      SELECT *
      FROM "RecipeCostingRecipe"
      WHERE "businessId" = ${businessId} AND "id" = ${id}
      LIMIT 1
    `);
    const row = rows[0];
    if (!row) throw new NotFoundException('Recipe not found');
    return row;
  }

  private async version(businessId: string, id: string) {
    const rows = await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
      SELECT *
      FROM "RecipeCostingVersion"
      WHERE "businessId" = ${businessId} AND "id" = ${id}
      LIMIT 1
    `);
    const row = rows[0];
    if (!row) throw new NotFoundException('Recipe version not found');
    return row;
  }

  private async ingredients(
    businessId: string,
    versionId: string,
    tx: any = this.prisma,
  ) {
    return (await tx.$queryRaw(Prisma.sql`
      SELECT
        i.*,
        pinned."versionNo" AS "subRecipeVersionNo"
      FROM "RecipeCostingIngredient" i
      LEFT JOIN "RecipeCostingVersion" pinned
        ON pinned."businessId" = i."businessId"
       AND pinned."id" = i."subRecipeVersionId"
      WHERE i."businessId" = ${businessId}
        AND i."recipeVersionId" = ${versionId}
      ORDER BY i."sortOrder" ASC, i."id" ASC
    `)) as IngredientRow[];
  }

  private importedText(value: unknown) {
    const clean = this.clean(value);
    if (!clean) return null;
    const legacy = [
      'Backfilled from legacy InventoryRecipeIngredient compatibility mapping.',
      'Legacy compatibility ingredient',
    ];
    const stripped = legacy.reduce(
      (current, token) => current.replace(token, '').trim(),
      clean,
    );
    return stripped || null;
  }

  private async operationalVersionForOutlet(
    businessId: string,
    recipeId: string,
    outletId: string,
    tx: any = this.prisma,
  ): Promise<VersionRow | null> {
    const rows = (await tx.$queryRaw(Prisma.sql`
      SELECT v.*
      FROM "RecipeCostingOutletAssignment" rcoa
      JOIN "RecipeCostingRecipe" r
        ON r."businessId" = rcoa."businessId"
       AND r."id" = rcoa."recipeId"
      JOIN LATERAL (
        SELECT candidate.*
        FROM "RecipeCostingVersion" candidate
        WHERE candidate."businessId" = r."businessId"
          AND candidate."recipeId" = r."id"
          AND candidate."status" = 'APPROVED'
          AND candidate."effectiveFromAt" IS NOT NULL
          AND candidate."effectiveToAt" IS NULL
          AND (
            (rcoa."activeOutletVersionId" IS NOT NULL AND candidate."id" = rcoa."activeOutletVersionId")
            OR
            (rcoa."activeOutletVersionId" IS NULL AND rcoa."profileMode" = 'PINNED_VERSION' AND rcoa."pinnedVersionId" IS NOT NULL AND candidate."id" = rcoa."pinnedVersionId")
            OR
            (rcoa."activeOutletVersionId" IS NULL AND rcoa."profileMode" = 'FOLLOW_BUSINESS_STANDARD' AND candidate."scope" = 'BUSINESS' AND candidate."versionNo" = r."currentVersionNo")
          )
        ORDER BY
          CASE WHEN candidate."id" = rcoa."activeOutletVersionId" THEN 0 ELSE 1 END,
          candidate."effectiveFromAt" DESC,
          candidate."versionNo" DESC
        LIMIT 1
      ) v ON TRUE
      WHERE rcoa."businessId" = ${businessId}
        AND rcoa."recipeId" = ${recipeId}
        AND rcoa."outletId" = ${outletId}
        AND rcoa."isActive" = true
        AND r."status" <> 'ARCHIVED'
      LIMIT 1
    `)) as VersionRow[];
    return rows[0] ?? null;
  }

  private async compatibleRecipeUnitIds(
    businessId: string,
    itemId: string,
  ) {
    const item = await this.prisma.inventoryItem.findFirst({
      where: { id: itemId, businessId, isActive: true, isTrashed: false },
      select: { stockUnitId: true },
    });
    if (!item?.stockUnitId) return [] as string[];

    const [globalRows, itemRows] = await Promise.all([
      this.prisma.inventoryUnitConversion.findMany({
        where: { businessId, isActive: true },
        select: { fromUnitId: true, toUnitId: true, factor: true },
      }),
      this.prisma.inventoryItemUnitConversion.findMany({
        where: { businessId, itemId, isActive: true, isTrashed: false },
        select: { fromUnitId: true, toUnitId: true, factor: true },
      }),
    ]);

    const adjacency = new Map<string, Set<string>>();
    const add = (
      from: string,
      to: string,
      factor: Prisma.Decimal | number | string | null | undefined,
    ) => {
      if (this.decimal(factor).lte(0)) return;
      const fromSet = adjacency.get(from) ?? new Set<string>();
      fromSet.add(to);
      adjacency.set(from, fromSet);
      const toSet = adjacency.get(to) ?? new Set<string>();
      toSet.add(from);
      adjacency.set(to, toSet);
    };
    for (const row of globalRows) add(row.fromUnitId, row.toUnitId, row.factor);
    for (const row of itemRows) add(row.fromUnitId, row.toUnitId, row.factor);

    const visited = new Set<string>([item.stockUnitId]);
    const queue = [item.stockUnitId];
    while (queue.length) {
      const current = queue.shift()!;
      for (const next of adjacency.get(current) ?? []) {
        if (visited.has(next)) continue;
        visited.add(next);
        queue.push(next);
      }
    }
    return [...visited];
  }

  private exchangeAuthoringCustomized(
    sourceVersion: VersionRow,
    sourceComponents: IngredientRow[],
    authoring: {
      normalizedFormula: any;
      normalizedComponents: any[];
    },
  ) {
    const formula = authoring.normalizedFormula;
    if (
      !this.decimal(formula.outputQuantity).eq(sourceVersion.outputQuantity) ||
      String(formula.outputUnitId ?? '') !== String(sourceVersion.outputUnitId ?? '') ||
      String(formula.outputUnitLabel ?? '') !== String(sourceVersion.outputUnitLabel ?? '') ||
      !this.decimal(formula.portionCount).eq(sourceVersion.portionCount) ||
      !this.decimal(formula.preparationLossPercent).eq(sourceVersion.preparationLossPercent) ||
      String(this.importedText(formula.notes) ?? '') !== String(this.importedText(sourceVersion.notes) ?? '')
    ) return true;

    if (authoring.normalizedComponents.length !== sourceComponents.length) return true;
    const sourceById = new Map(sourceComponents.map((row) => [row.id, row] as const));
    for (const component of authoring.normalizedComponents) {
      const source = component.sourceComponentId
        ? sourceById.get(String(component.sourceComponentId))
        : null;
      if (!source) return true;
      if (String(component.componentType) !== String(source.componentType)) return true;
      if (!this.decimal(component.quantity).eq(source.quantity)) return true;
      if (!this.decimal(component.wastePercent).eq(source.wastePercent)) return true;
      if (String(component.unitId ?? '') !== String(source.unitId ?? '')) return true;
      if (String(component.unitLabel ?? '') !== String(source.unitLabel ?? '')) return true;
      if (String(this.importedText(component.note) ?? '') !== String(this.importedText(source.note) ?? '')) return true;
      if (component.componentType === 'INVENTORY_ITEM') {
        if (String(component.destinationInventoryItemId ?? '') !== String(source.inventoryItemId ?? '')) return true;
        if (!this.decimal(component.conversionFactor ?? 1).eq(1)) return true;
        if (!this.decimal(component.yieldPercent ?? 100).eq(100)) return true;
      } else if (String(component.destinationSubRecipeId ?? '') !== String(source.subRecipeId ?? '')) {
        return true;
      }
    }
    return false;
  }

  private async auditEvent(
    tx: Prisma.TransactionClient,
    input: {
      businessId: string;
      recipeId?: string | null;
      versionId?: string | null;
      action: string;
      actorUserId?: string | null;
      reason?: string | null;
      before?: unknown;
      after?: unknown;
      metadata?: unknown;
    },
  ) {
    const beforeJson =
      input.before === undefined ? null : this.json(input.before);
    const afterJson =
      input.after === undefined ? null : this.json(input.after);

    const metadataRecord =
      input.metadata && typeof input.metadata === 'object' && !Array.isArray(input.metadata)
        ? { ...(input.metadata as Record<string, unknown>) }
        : {};
    const afterRecord =
      input.after && typeof input.after === 'object' && !Array.isArray(input.after)
        ? (input.after as Record<string, unknown>)
        : {};
    const beforeRecord =
      input.before && typeof input.before === 'object' && !Array.isArray(input.before)
        ? (input.before as Record<string, unknown>)
        : {};

    const versionAuthorityRows = input.versionId
      ? await tx.$queryRaw<Array<{ scope: string; outletId: string | null; outletVersionNo: number | null }>>(Prisma.sql`
          SELECT "scope"::text AS scope, "outletId", "outletVersionNo"
          FROM "RecipeCostingVersion"
          WHERE "businessId" = ${input.businessId}
            AND "id" = ${input.versionId}
          LIMIT 1
        `)
      : [];
    const versionAuthority = versionAuthorityRows[0] ?? null;
    const embeddedOutletId = this.clean(
      versionAuthority?.outletId
        ?? metadataRecord.authorityOutletId
        ?? metadataRecord.outletId
        ?? afterRecord.outletId
        ?? beforeRecord.outletId,
    );
    const embeddedScope = String(
      versionAuthority?.scope
        ?? metadataRecord.authorityScope
        ?? metadataRecord.scope
        ?? afterRecord.scope
        ?? beforeRecord.scope
        ?? (embeddedOutletId ? 'OUTLET' : 'BUSINESS'),
    ).toUpperCase() === 'OUTLET'
      ? 'OUTLET'
      : 'BUSINESS';
    const metadataJson = this.json({
      ...metadataRecord,
      authorityScope: embeddedScope,
      authorityOutletId: embeddedScope === 'OUTLET' ? embeddedOutletId : null,
      authorityOutletVersionNo: versionAuthority?.outletVersionNo ?? null,
      scope: metadataRecord.scope ?? embeddedScope,
      outletId: metadataRecord.outletId ?? (embeddedScope === 'OUTLET' ? embeddedOutletId : null),
    });

    await tx.$executeRaw(Prisma.sql`
      INSERT INTO "RecipeCostingAuditEvent"
        ("id","businessId","recipeId","versionId","action","actorUserId","reason",
         "before","after","metadata","createdAt")
      VALUES
        (${randomUUID()}, ${input.businessId}, ${input.recipeId ?? null},
         ${input.versionId ?? null}, ${input.action}, ${input.actorUserId ?? null},
         ${input.reason ?? null},
         ${beforeJson}::jsonb, ${afterJson}::jsonb, ${metadataJson}::jsonb,
         CURRENT_TIMESTAMP)
    `);
  }

  private async approvalPolicy(
    businessId: string,
    tx: any = this.prisma,
  ): Promise<RecipeApprovalPolicyView> {
    const row = await tx.recipeCostingPolicy.findUnique({
      where: { businessId },
      select: {
        approvalMode: true,
        recordVersion: true,
        updatedByUserId: true,
        updatedAt: true,
      },
    });

    if (!row) {
      return {
        approvalMode: 'PERMISSION_ONLY',
        recordVersion: 0,
        configured: false,
        updatedByUserId: null,
        updatedAt: null,
      };
    }

    return {
      approvalMode: row.approvalMode as RecipeApprovalMode,
      recordVersion: row.recordVersion,
      configured: true,
      updatedByUserId: row.updatedByUserId,
      updatedAt: row.updatedAt,
    };
  }

  async governancePolicy(businessId: string) {
    return this.approvalPolicy(businessId);
  }

  async updateGovernancePolicy(
    actor: Actor,
    dto: UpdateRecipeCostingPolicyDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const current = await this.approvalPolicy(actor.businessId, tx);
      if (current.recordVersion !== dto.expectedVersion) {
        throw new ConflictException(
          'Recipe approval policy changed. Refresh and try again.',
        );
      }

      const before = {
        approvalMode: current.approvalMode,
        recordVersion: current.recordVersion,
        configured: current.configured,
      };

      const savedRows = await tx.$queryRaw<Array<{
        approvalMode: RecipeApprovalMode;
        recordVersion: number;
        updatedByUserId: string | null;
        updatedAt: Date;
      }>>(Prisma.sql`
        INSERT INTO "RecipeCostingPolicy"
          ("id","businessId","approvalMode","recordVersion","updatedByUserId","createdAt","updatedAt")
        VALUES
          (${randomUUID()}, ${actor.businessId},
           CAST(${dto.approvalMode} AS "RecipeCostingApprovalMode"),
           1, ${actor.userId}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT ("businessId") DO UPDATE
        SET "approvalMode" = EXCLUDED."approvalMode",
            "recordVersion" = "RecipeCostingPolicy"."recordVersion" + 1,
            "updatedByUserId" = EXCLUDED."updatedByUserId",
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "RecipeCostingPolicy"."recordVersion" = ${dto.expectedVersion}
        RETURNING "approvalMode","recordVersion","updatedByUserId","updatedAt"
      `);
      const saved = savedRows[0];
      if (!saved) {
        throw new ConflictException(
          'Recipe approval policy changed. Refresh and try again.',
        );
      }

      const after = {
        approvalMode: saved.approvalMode as RecipeApprovalMode,
        recordVersion: saved.recordVersion,
        configured: true,
      };

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        action: 'APPROVAL_POLICY_CHANGED',
        actorUserId: actor.userId,
        reason: this.clean(dto.reason),
        before,
        after,
        metadata: {
          authority: 'BUSINESS_RECIPE_APPROVAL_POLICY',
          permissionRequired: 'inventory.recipe.manage',
        },
      });

      return {
        ...after,
        updatedByUserId: saved.updatedByUserId,
        updatedAt: saved.updatedAt,
      };
    });
  }

  async lookups(businessId: string, outletId: string) {
    const scope = await this.resolveCostScope(businessId, 'OUTLET', outletId);
    if (!scope.outletId) {
      throw new BadRequestException('Current outlet is required for Recipe lookups');
    }

    const [menuItemRows, inventoryItems, units, subRecipes, lifecycleCalendar] = await Promise.all([
      this.prisma.menuItem.findMany({
        where: {
          businessId,
          isDeleted: false,
          outletAssignments: {
            some: { outletId: scope.outletId, isAvailable: true },
          },
        },
        select: {
          id: true,
          name: true,
          costPrice: true,
          category: { select: { id: true, name: true } },
          department: { select: { id: true, name: true } },
          outletAssignments: {
            where: { outletId: scope.outletId },
            take: 1,
            select: { priceOverride: true, isAvailable: true, showInPOS: true },
          },
        },
        orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }],
      }),
      this.prisma.inventoryItem.findMany({
        where: {
          businessId,
          isTrashed: false,
          isActive: true,
          outletSettings: {
            some: {
              businessId,
              outletId: scope.outletId,
              isActive: true,
            },
          },
        },
        select: {
          id: true,
          name: true,
          unit: true,
          costPrice: true,
          stockUnitId: true,
          consumptionUnitId: true,
          stockUnit: { select: { id: true, name: true, value: true, dimension: true } },
          consumptionUnit: { select: { id: true, name: true, value: true, dimension: true } },
        },
        orderBy: { name: 'asc' },
      }),
      this.prisma.inventoryUnit.findMany({
        where: { businessId, isActive: true },
        select: { id: true, name: true, value: true, dimension: true },
        orderBy: [{ dimension: 'asc' }, { sortOrder: 'asc' }, { name: 'asc' }],
      }),
      this.prisma.$queryRaw<RecipeLookupRow[]>(Prisma.sql`
        SELECT
          r."id",
          r."menuItemId",
          r."recipeCode",
          mi."name" AS "name",
          r."name" AS "internalLabel",
          r."status"
        FROM "RecipeCostingRecipe" r
        JOIN "MenuItem" mi
          ON mi."id" = r."menuItemId"
         AND mi."businessId" = r."businessId"
         AND mi."isDeleted" = false
        JOIN "RecipeCostingOutletAssignment" rcoa
          ON rcoa."businessId" = r."businessId"
         AND rcoa."recipeId" = r."id"
         AND rcoa."outletId" = ${scope.outletId}
         AND rcoa."isActive" = true
        JOIN "MenuItemOutletAssignment" moa
          ON moa."businessId" = r."businessId"
         AND moa."menuItemId" = r."menuItemId"
         AND moa."outletId" = ${scope.outletId}
         AND moa."isAvailable" = true
        WHERE r."businessId" = ${businessId}
          AND r."status" = 'ACTIVE'
          AND r."currentVersionNo" IS NOT NULL
        ORDER BY mi."name" ASC
      `),
      this.prisma.$transaction(async (tx) => this.businessCalendarDateTx(tx, businessId)),
    ]);

    const existingRecipeRows = menuItemRows.length
      ? await this.prisma.recipeCostingRecipe.findMany({
          where: {
            businessId,
            menuItemId: { in: menuItemRows.map((item) => item.id) },
          },
          select: { id: true, menuItemId: true, recipeCode: true, status: true },
        })
      : [];
    const existingRecipeByMenuItem = new Map(
      existingRecipeRows.map((recipe) => [recipe.menuItemId, recipe]),
    );

    const menuItems = menuItemRows.map((item) => {
      const assignment = item.outletAssignments[0];
      const existingRecipe = existingRecipeByMenuItem.get(item.id) ?? null;
      return {
        id: item.id,
        name: item.name,
        costPrice: item.costPrice,
        category: item.category,
        department: item.department,
        price: assignment?.priceOverride ?? null,
        outletSellingPrice: assignment?.priceOverride ?? null,
        outletIsAvailable: assignment?.isAvailable ?? false,
        outletShowInPOS: assignment?.showInPOS ?? false,
        existingRecipeId: existingRecipe?.id ?? null,
        existingRecipeCode: existingRecipe?.recipeCode ?? null,
        existingRecipeStatus: existingRecipe?.status ?? null,
      };
    });

    const inventoryItemsWithRecipeUnits = await Promise.all(
      inventoryItems.map(async (item) => ({
        ...item,
        allowedRecipeUnitIds: await this.compatibleRecipeUnitIds(businessId, item.id),
      })),
    );

    const approvalPolicy = await this.approvalPolicy(businessId);

    return {
      menuItems,
      inventoryItems: inventoryItemsWithRecipeUnits,
      units,
      subRecipes,
      lifecycleDate: lifecycleCalendar.businessDate,
      lifecycleLocalDate: lifecycleCalendar.localCalendarDate,
      lifecycleTimezone: lifecycleCalendar.timezone,
      lifecycleCutoffTime: lifecycleCalendar.cutoffTime,
      approvalPolicy,
      currentOutlet: scope,
    };
  }

  async list(
    businessId: string,
    options: { scope: RecipeCostScope; outletId?: string | null },
  ) {
    const scope = await this.resolveCostScope(
      businessId,
      options.scope,
      options.outletId ?? null,
    );
    if (scope.scope !== 'OUTLET' || !scope.outletId) {
      throw new BadRequestException('Operational Recipe list requires an outlet scope');
    }

    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        r.*,
        mi."name" AS "displayName",
        r."name" AS "internalLabel",
        mi."isDeleted" AS "menuItemIsDeleted",
        mi."isAvailable" AS "businessMenuItemIsAvailable",
        mi."showInPOS" AS "businessMenuItemShowInPOS",
        rcoa."id" AS "recipeOutletAssignmentId",
        rcoa."recordVersion" AS "recipeOutletAssignmentVersion",
        rcoa."origin" AS "recipeOutletAssignmentOrigin",
        rcoa."profileMode" AS "recipeOutletProfileMode",
        rcoa."outletMenuItemId" AS "outletMenuItemId",
        rcoa."pinnedVersionId" AS "pinnedVersionId",
        rcoa."sourceVersionId" AS "recipeSourceVersionId",
        rcoa."sourceOutletId" AS "recipeSourceOutletId",
        rcoa."activeOutletVersionId" AS "activeOutletVersionId",
        rcoa."assignedAt" AS "recipeOutletAssignedAt",
        moa."id" AS "menuOutletAssignmentId",
        moa."isAvailable" AS "menuItemIsAvailable",
        moa."showInPOS" AS "menuItemShowInPOS",
        moa."priceOverride" AS "menuOutletPriceOverride",
        CASE
          WHEN r."status" = 'ARCHIVED' THEN 'ARCHIVED'
          WHEN mi."isDeleted" = true THEN 'UNAVAILABLE'
          WHEN opv."id" IS NULL AND w."id" IS NOT NULL THEN 'DRAFT_ONLY'
          WHEN opv."id" IS NULL THEN 'NOT_OPERATIONAL'
          WHEN moa."id" IS NULL THEN 'UNASSIGNED'
          WHEN moa."isAvailable" = false THEN 'UNAVAILABLE'
          ELSE 'AVAILABLE'
        END AS "operationalStatus",
        moa."priceOverride" AS "menuPrice",
        mi."price" AS "businessMenuPrice",
        mi."costPrice" AS "legacyCostPrice",
        c."name" AS "categoryName",
        pd."name" AS "departmentName",
        opv."id" AS "currentVersionId",
        opv."versionNo" AS "operationalVersionNo",
        CASE
          WHEN rcoa."origin" = 'LEGACY_RETAINED' AND opv."scope" = 'BUSINESS'
            THEN 'OUTLET'::"RecipeCostingVersionScope"
          ELSE opv."scope"
        END AS "operationalVersionScope",
        CASE
          WHEN rcoa."origin" = 'LEGACY_RETAINED' AND opv."scope" = 'BUSINESS'
            THEN opv."versionNo"
          ELSE opv."outletVersionNo"
        END AS "operationalOutletVersionNo",
        opv."status" AS "currentVersionStatus",
        opv."effectiveFrom" AS "currentEffectiveFrom",
        opv."effectiveTo" AS "currentEffectiveTo",
        opv."effectiveFromAt" AS "currentEffectiveFromAt",
        opv."effectiveToAt" AS "currentEffectiveToAt",
        opv."sourceVersionId" AS "operationalSourceVersionId",
        opv."sourceOutletId" AS "operationalSourceOutletId",
        opv."portionCount",
        opv."outputQuantity",
        w."id" AS "workingVersionId",
        w."status" AS "workingVersionStatus",
        w."versionNo" AS "workingVersionNo",
        w."scope" AS "workingVersionScope",
        w."outletVersionNo" AS "workingOutletVersionNo",
        w."sourceVersionId" AS "workingSourceVersionId",
        sv."id" AS "scheduledVersionId",
        sv."versionNo" AS "scheduledVersionNo",
        sv."scope" AS "scheduledVersionScope",
        sv."outletVersionNo" AS "scheduledOutletVersionNo",
        sv."scheduledEffectiveDate" AS "scheduledEffectiveDate",
        sv."scheduledEffectiveAt" AS "scheduledEffectiveAt",
        sv."activationAttemptCount" AS "scheduledActivationAttemptCount",
        sv."activationLastAttemptAt" AS "scheduledActivationLastAttemptAt",
        sv."activationError" AS "scheduledActivationError",
        snap."portionCost" AS "latestPortionCost",
        snap."foodCostPercent" AS "latestFoodCostPercent",
        snap."grossMarginAmount" AS "latestGrossMarginAmount",
        snap."calculatedAt" AS "latestCalculatedAt",
        ${scope.scope}::text AS "costScope",
        ${scope.outletId}::text AS "costOutletId",
        ${scope.outletName}::text AS "costOutletName"
      FROM "RecipeCostingRecipe" r
      JOIN "RecipeCostingOutletAssignment" rcoa
        ON rcoa."businessId" = r."businessId"
       AND rcoa."recipeId" = r."id"
       AND rcoa."outletId" = ${scope.outletId}
       AND rcoa."isActive" = true
      JOIN "MenuItem" mi
        ON mi."id" = COALESCE(rcoa."outletMenuItemId", r."menuItemId")
       AND mi."businessId" = r."businessId"
      LEFT JOIN "MenuItemOutletAssignment" moa
        ON moa."businessId" = r."businessId"
       AND moa."menuItemId" = COALESCE(rcoa."outletMenuItemId", r."menuItemId")
       AND moa."outletId" = ${scope.outletId}
      LEFT JOIN "MenuCategory" c ON c."id" = mi."categoryId"
      LEFT JOIN "ProductionDepartment" pd ON pd."id" = mi."departmentId"
      LEFT JOIN "RecipeCostingVersion" opv
        ON opv."businessId" = r."businessId"
       AND opv."recipeId" = r."id"
       AND opv."status" = 'APPROVED'
       AND opv."effectiveFromAt" IS NOT NULL
       AND opv."effectiveToAt" IS NULL
       AND (
         (rcoa."activeOutletVersionId" IS NOT NULL AND opv."id" = rcoa."activeOutletVersionId")
         OR
         (rcoa."activeOutletVersionId" IS NULL AND rcoa."profileMode" = 'PINNED_VERSION' AND rcoa."pinnedVersionId" IS NOT NULL AND opv."id" = rcoa."pinnedVersionId")
         OR
         (rcoa."activeOutletVersionId" IS NULL AND rcoa."profileMode" = 'FOLLOW_BUSINESS_STANDARD' AND opv."scope" = 'BUSINESS' AND opv."versionNo" = r."currentVersionNo")
       )
      LEFT JOIN LATERAL (
        SELECT x."id", x."status", x."versionNo", x."scope", x."outletVersionNo", x."sourceVersionId"
        FROM "RecipeCostingVersion" x
        WHERE x."businessId" = r."businessId"
          AND x."recipeId" = r."id"
          AND x."status" IN ('DRAFT','SUBMITTED')
          AND x."scope" = 'OUTLET'
          AND x."outletId" = ${scope.outletId}
        ORDER BY x."createdAt" DESC
        LIMIT 1
      ) w ON TRUE
      LEFT JOIN LATERAL (
        SELECT x."id", x."versionNo", x."scope", x."outletVersionNo", x."scheduledEffectiveDate", x."scheduledEffectiveAt", x."activationAttemptCount", x."activationLastAttemptAt", x."activationError"
        FROM "RecipeCostingVersion" x
        WHERE x."businessId" = r."businessId"
          AND x."recipeId" = r."id"
          AND x."status" = 'APPROVED'
          AND x."effectiveFromAt" IS NULL
          AND x."scheduledEffectiveAt" IS NOT NULL
          AND x."scope" = 'OUTLET'
          AND x."outletId" = ${scope.outletId}
        ORDER BY x."createdAt" DESC
        LIMIT 1
      ) sv ON TRUE
      LEFT JOIN LATERAL (
        SELECT cs.*
        FROM "RecipeCostingSnapshot" cs
        WHERE cs."businessId" = r."businessId"
          AND cs."recipeId" = r."id"
          AND cs."recipeVersionId" = opv."id"
          AND (
            (
              rcoa."origin" = 'LEGACY_RETAINED'
              AND opv."scope" = 'BUSINESS'
              AND cs."scope" = 'BUSINESS'
              AND cs."outletId" IS NULL
            )
            OR
            (
              opv."scope" = 'OUTLET'
              AND cs."scope" = 'OUTLET'
              AND cs."outletId" = ${scope.outletId}
            )
          )
        ORDER BY cs."calculatedAt" DESC
        LIMIT 1
      ) snap ON TRUE
      WHERE r."businessId" = ${businessId}
      ORDER BY mi."name" ASC
    `);
  }

  async detail(
    businessId: string,
    id: string,
    options: { outletId?: string | null } = {},
  ) {
    const recipe = await this.recipe(businessId, id);
    const requestedOutletId = this.clean(options.outletId);
    const scope = requestedOutletId
      ? await this.resolveCostScope(businessId, 'OUTLET', requestedOutletId)
      : null;
    const recipeOutletAssignment = scope
      ? await this.prisma.recipeCostingOutletAssignment.findUnique({
          where: {
            businessId_recipeId_outletId: {
              businessId,
              recipeId: recipe.id,
              outletId: scope.outletId!,
            },
          },
          select: {
            id: true,
            outletId: true,
            isActive: true,
            recordVersion: true,
            origin: true,
            profileMode: true,
            outletMenuItemId: true,
            pinnedVersionId: true,
            sourceVersionId: true,
            sourceOutletId: true,
            activeOutletVersionId: true,
            assignedAt: true,
            assignedByUserId: true,
          },
        })
      : null;

    if (scope && !recipeOutletAssignment?.isActive) {
      throw new NotFoundException({
        code: 'RECIPE_NOT_AVAILABLE_IN_CURRENT_OUTLET',
        message: 'This Recipe is not in use by the current outlet. Use Add From Another Outlet to add it deliberately.',
        recipeId: recipe.id,
        menuItemId: recipe.menuItemId,
        outletId: scope.outletId,
      });
    }

    const legacyRetainedHistoryProjection = Boolean(
      scope && recipeOutletAssignment?.origin === 'LEGACY_RETAINED',
    );

    const effectiveMenuItemId =
      scope && recipeOutletAssignment?.outletMenuItemId
        ? recipeOutletAssignment.outletMenuItemId
        : recipe.menuItemId;
    const [menuItem, assignment, versions] = await Promise.all([
      this.prisma.menuItem.findFirst({
        where: { id: effectiveMenuItemId, businessId },
        select: {
          id: true,
          name: true,
          price: true,
          costPrice: true,
          isDeleted: true,
          isAvailable: true,
          showInPOS: true,
          category: { select: { id: true, name: true } },
          department: { select: { id: true, name: true } },
        },
      }),
      scope
        ? this.prisma.menuItemOutletAssignment.findFirst({
            where: {
              businessId,
              menuItemId: effectiveMenuItemId,
              outletId: scope.outletId!,
            },
            select: {
              id: true,
              outletId: true,
              isAvailable: true,
              showInPOS: true,
              priceOverride: true,
              recordVersion: true,
              updatedAt: true,
            },
          })
        : Promise.resolve(null),
      this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${businessId}
          AND "recipeId" = ${id}
          AND (
            (
              ${scope?.outletId ?? null}::text IS NOT NULL
              AND (
                ("scope" = 'OUTLET' AND "outletId" = ${scope?.outletId ?? null})
                OR (
                  ${legacyRetainedHistoryProjection}
                  AND "scope" = 'BUSINESS'
                  AND "versionNo" > 0
                  AND "versionNo" <= ${recipe.currentVersionNo ?? 0}
                )
              )
            )
            OR (${scope?.outletId ?? null}::text IS NULL AND "scope" = 'BUSINESS')
          )
        ORDER BY
          CASE WHEN "scope" = 'OUTLET' THEN 0 ELSE 1 END,
          CASE WHEN "versionNo" = 0 THEN 0 ELSE 1 END,
          "versionNo" DESC,
          "createdAt" DESC
      `),
    ]);

    const hydrated = [];
    for (const row of versions) {
      const projectedRow =
        legacyRetainedHistoryProjection && row.scope === 'BUSINESS'
          ? {
              ...row,
              scope: 'OUTLET',
              outletId: scope?.outletId ?? null,
              outletVersionNo: row.versionNo,
              legacyRetainedHistoryProjection: true,
            }
          : row;
      hydrated.push({
        ...projectedRow,
        ingredients: await this.ingredients(businessId, row.id),
      });
    }

    const businessReferenceRows = scope && recipe.currentVersionNo && !legacyRetainedHistoryProjection
      ? await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
          SELECT *
          FROM "RecipeCostingVersion"
          WHERE "businessId" = ${businessId}
            AND "recipeId" = ${id}
            AND "scope" = 'BUSINESS'
            AND "versionNo" = ${recipe.currentVersionNo}
          ORDER BY "createdAt" DESC
          LIMIT 1
        `)
      : [];
    const businessReferenceVersion = businessReferenceRows[0]
      ? {
          ...businessReferenceRows[0],
          ingredients: await this.ingredients(businessId, businessReferenceRows[0].id),
        }
      : null;
    const outletApprovedVersionCount = scope
      ? hydrated.filter(
          (row) =>
            row.scope === 'OUTLET' &&
            row.outletId === scope.outletId &&
            Number(row.outletVersionNo ?? row.versionNo) > 0 &&
            !['DRAFT', 'SUBMITTED'].includes(row.status),
        ).length
      : hydrated.filter(
          (row) =>
            row.scope === 'BUSINESS' &&
            row.versionNo > 0 &&
            !['DRAFT', 'SUBMITTED'].includes(row.status),
        ).length;

    const operationalVersion = scope
      ? await this.operationalVersionForOutlet(
          businessId,
          recipe.id,
          scope.outletId!,
        )
      : hydrated.find(
          (row) =>
            row.scope === 'BUSINESS' &&
            row.versionNo === recipe.currentVersionNo &&
            row.status === 'APPROVED',
        ) ?? null;

    const localWorkingVersion = scope
      ? hydrated.find(
          (row) =>
            row.scope === 'OUTLET' &&
            row.outletId === scope.outletId &&
            (row.status === 'DRAFT' || row.status === 'SUBMITTED'),
        ) ?? null
      : null;

    const operationalVersionForView =
      legacyRetainedHistoryProjection && operationalVersion?.scope === 'BUSINESS'
        ? {
            ...operationalVersion,
            scope: 'OUTLET',
            outletId: scope?.outletId ?? null,
            outletVersionNo: operationalVersion.versionNo,
            legacyRetainedHistoryProjection: true,
          }
        : operationalVersion;

    const operationalStatus =
      recipe.status === 'ARCHIVED'
        ? 'ARCHIVED'
        : menuItem?.isDeleted
          ? 'UNAVAILABLE'
          : scope
            ? !operationalVersion && localWorkingVersion
              ? 'DRAFT_ONLY'
              : !operationalVersion
                ? 'NOT_OPERATIONAL'
                : !assignment
                  ? 'UNASSIGNED'
                  : assignment.isAvailable === false
                    ? 'UNAVAILABLE'
                    : 'AVAILABLE'
            : 'AVAILABLE';
    const effectivePrice = scope
      ? assignment
        ? assignment.priceOverride
        : null
      : menuItem?.price ?? null;

    return {
      recipe: {
        ...recipe,
        displayName: menuItem?.name ?? recipe.name,
        internalLabel: recipe.name,
        menuItemIsDeleted: menuItem?.isDeleted ?? false,
        menuItemIsAvailable: scope
          ? assignment?.isAvailable ?? false
          : menuItem?.isAvailable ?? false,
        menuItemShowInPOS: scope
          ? assignment?.showInPOS ?? false
          : menuItem?.showInPOS ?? false,
        recipeOutletAssigned: scope ? Boolean(recipeOutletAssignment?.isActive) : true,
        recipeOutletAssignmentId: recipeOutletAssignment?.id ?? null,
        recipeOutletAssignmentOrigin: recipeOutletAssignment?.origin ?? null,
        recipeOutletProfileMode: recipeOutletAssignment?.profileMode ?? null,
        outletMenuItemId: recipeOutletAssignment?.outletMenuItemId ?? null,
        pinnedVersionId: recipeOutletAssignment?.pinnedVersionId ?? null,
        activeOutletVersionId: recipeOutletAssignment?.activeOutletVersionId ?? null,
        recipeSourceVersionId: recipeOutletAssignment?.sourceVersionId ?? null,
        recipeSourceOutletId: recipeOutletAssignment?.sourceOutletId ?? null,
        recipeOutletAssignedAt: recipeOutletAssignment?.assignedAt ?? null,
        operationalVersionId: operationalVersionForView?.id ?? null,
        operationalVersionNo: operationalVersionForView?.versionNo ?? null,
        operationalVersionScope: operationalVersionForView?.scope ?? null,
        operationalOutletVersionNo: operationalVersionForView?.outletVersionNo ?? null,
        operationalVersionStatus: operationalVersionForView?.status ?? null,
        localWorkingVersionId: localWorkingVersion?.id ?? null,
        localWorkingVersionStatus: localWorkingVersion?.status ?? null,
        operationalStatus,
        menuOutletAssigned: scope ? Boolean(assignment) : true,
        menuPrice: effectivePrice,
        businessMenuPrice: menuItem?.price ?? null,
        costScope: scope?.scope ?? 'BUSINESS',
        costOutletId: scope?.outletId ?? null,
        costOutletName: scope?.outletName ?? null,
      },
      menuItem: menuItem
        ? {
            ...menuItem,
            price: effectivePrice,
            businessPrice: menuItem.price,
            outletAssignment: assignment,
            recipeOutletAssignment,
          }
        : null,
      versions: hydrated,
      authority: {
        scope: scope ? 'OUTLET' : 'BUSINESS',
        outletId: scope?.outletId ?? null,
        outletName: scope?.outletName ?? null,
        approvedVersionCount: outletApprovedVersionCount,
      },
      businessReference: businessReferenceVersion
        ? {
            currentVersion: businessReferenceVersion,
            currentVersionNo: businessReferenceVersion.versionNo,
            operationalHere: operationalVersion?.scope === 'BUSINESS' && operationalVersion.id === businessReferenceVersion.id,
          }
        : null,
    };
  }

  async assertRecipeOutletAuthority(
    businessId: string,
    recipeId: string,
    outletId: string,
  ) {
    const assignment = await this.prisma.recipeCostingOutletAssignment.findUnique({
      where: {
        businessId_recipeId_outletId: { businessId, recipeId, outletId },
      },
      select: { id: true, isActive: true },
    });
    if (!assignment?.isActive) {
      throw new NotFoundException({
        code: 'RECIPE_NOT_AVAILABLE_IN_CURRENT_OUTLET',
        message:
          'This Recipe is not in use by the current outlet. Use Add From Another Outlet before managing it here.',
      });
    }
  }

  async assertVersionOutletAuthority(
    businessId: string,
    versionId: string,
    outletId: string,
  ) {
    const rows = await this.prisma.$queryRaw<Array<{ id: string; scope: string; versionOutletId: string | null }>>(Prisma.sql`
      SELECT v."id", v."scope"::text AS scope, v."outletId" AS "versionOutletId"
      FROM "RecipeCostingVersion" v
      LEFT JOIN "RecipeCostingOutletAssignment" rcoa
        ON rcoa."businessId" = v."businessId"
       AND rcoa."recipeId" = v."recipeId"
       AND rcoa."outletId" = ${outletId}
       AND rcoa."isActive" = true
      WHERE v."businessId" = ${businessId}
        AND v."id" = ${versionId}
        AND (
          (v."scope" = 'OUTLET' AND v."outletId" = ${outletId} AND rcoa."id" IS NOT NULL)
          OR
          (v."scope" = 'BUSINESS' AND rcoa."id" IS NOT NULL)
        )
      LIMIT 1
    `);
    if (!rows[0]) {
      throw new NotFoundException({
        code: 'RECIPE_VERSION_NOT_AVAILABLE_IN_CURRENT_OUTLET',
        message:
          'This Recipe version is not available from the current outlet context.',
      });
    }
  }

  private async missingSubRecipeOutletAssignments(
    businessId: string,
    versionId: string,
    outletId: string,
  ) {
    return this.prisma.$queryRaw<Array<{
      recipeId: string;
      recipeCode: string;
      displayName: string;
    }>>(Prisma.sql`
      WITH RECURSIVE deps("recipeId", "versionId", "path") AS (
        SELECT
          i."subRecipeId" AS "recipeId",
          COALESCE(i."subRecipeVersionId", cv."id") AS "versionId",
          ARRAY[i."subRecipeId"]::text[] AS "path"
        FROM "RecipeCostingIngredient" i
        JOIN "RecipeCostingRecipe" sr
          ON sr."id" = i."subRecipeId"
         AND sr."businessId" = i."businessId"
        LEFT JOIN "RecipeCostingVersion" cv
          ON cv."businessId" = sr."businessId"
         AND cv."recipeId" = sr."id"
         AND cv."versionNo" = sr."currentVersionNo"
         AND cv."status" = 'APPROVED'
        WHERE i."businessId" = ${businessId}
          AND i."recipeVersionId" = ${versionId}
          AND i."componentType" = 'SUB_RECIPE'
          AND i."subRecipeId" IS NOT NULL

        UNION ALL

        SELECT
          i."subRecipeId" AS "recipeId",
          COALESCE(i."subRecipeVersionId", cv."id") AS "versionId",
          d."path" || i."subRecipeId"
        FROM deps d
        JOIN "RecipeCostingIngredient" i
          ON i."businessId" = ${businessId}
         AND i."recipeVersionId" = d."versionId"
         AND i."componentType" = 'SUB_RECIPE'
         AND i."subRecipeId" IS NOT NULL
        JOIN "RecipeCostingRecipe" sr
          ON sr."id" = i."subRecipeId"
         AND sr."businessId" = i."businessId"
        LEFT JOIN "RecipeCostingVersion" cv
          ON cv."businessId" = sr."businessId"
         AND cv."recipeId" = sr."id"
         AND cv."versionNo" = sr."currentVersionNo"
         AND cv."status" = 'APPROVED'
        WHERE cardinality(d."path") < 32
          AND NOT i."subRecipeId" = ANY(d."path")
      )
      SELECT DISTINCT
        sr."id" AS "recipeId",
        sr."recipeCode",
        mi."name" AS "displayName"
      FROM deps d
      JOIN "RecipeCostingRecipe" sr
        ON sr."id" = d."recipeId"
       AND sr."businessId" = ${businessId}
      JOIN "MenuItem" mi
        ON mi."id" = sr."menuItemId"
       AND mi."businessId" = sr."businessId"
      LEFT JOIN "RecipeCostingOutletAssignment" rcoa
        ON rcoa."businessId" = sr."businessId"
       AND rcoa."recipeId" = sr."id"
       AND rcoa."outletId" = ${outletId}
       AND rcoa."isActive" = true
      WHERE rcoa."id" IS NULL
      ORDER BY mi."name" ASC
    `);
  }

  private async missingOperationalSubRecipes(
    businessId: string,
    versionId: string,
    outletId: string,
    path: string[] = [],
  ): Promise<Array<{ recipeId: string; recipeCode: string; displayName: string; reason: string }>> {
    const version = await this.version(businessId, versionId);
    if (path.includes(version.recipeId)) {
      throw new BadRequestException('Recipe/sub-recipe cycle detected');
    }
    const nextPath = [...path, version.recipeId];
    const rows = await this.ingredients(businessId, version.id);
    const missing: Array<{ recipeId: string; recipeCode: string; displayName: string; reason: string }> = [];
    for (const row of rows) {
      if (row.componentType !== 'SUB_RECIPE' || !row.subRecipeId) continue;
      const subRecipe = await this.prisma.$queryRaw<Array<{ id: string; recipeCode: string; displayName: string }>>(Prisma.sql`
        SELECT r."id", r."recipeCode", mi."name" AS "displayName"
        FROM "RecipeCostingRecipe" r
        JOIN "MenuItem" mi ON mi."businessId" = r."businessId" AND mi."id" = r."menuItemId"
        WHERE r."businessId" = ${businessId} AND r."id" = ${row.subRecipeId} AND r."status" <> 'ARCHIVED'
        LIMIT 1
      `);
      const meta = subRecipe[0] ?? {
        id: row.subRecipeId,
        recipeCode: row.subRecipeId,
        displayName: row.subRecipeId,
      };
      const operational = await this.operationalVersionForOutlet(
        businessId,
        row.subRecipeId,
        outletId,
      );
      if (!operational) {
        missing.push({
          recipeId: meta.id,
          recipeCode: meta.recipeCode,
          displayName: meta.displayName,
          reason: 'NO_EFFECTIVE_SAME_OUTLET_VERSION',
        });
        continue;
      }
      const nested = await this.missingOperationalSubRecipes(
        businessId,
        operational.id,
        outletId,
        nextPath,
      );
      missing.push(...nested);
    }
    const unique = new Map(missing.map((row) => [`${row.recipeId}:${row.reason}`, row] as const));
    return [...unique.values()];
  }

  private async assertVersionSubRecipesAvailableInOutlet(
    businessId: string,
    versionId: string,
    outletId: string,
  ) {
    const missingAssignments = await this.missingSubRecipeOutletAssignments(
      businessId,
      versionId,
      outletId,
    );
    const missingOperational = await this.missingOperationalSubRecipes(
      businessId,
      versionId,
      outletId,
    );
    const combined = new Map<string, any>();
    for (const row of missingAssignments) {
      combined.set(row.recipeId, { ...row, reason: 'OUTLET_ASSIGNMENT_REQUIRED' });
    }
    for (const row of missingOperational) {
      combined.set(row.recipeId, row);
    }
    const missing = [...combined.values()];
    if (missing.length) {
      throw new ConflictException({
        code: 'SUB_RECIPE_OUTLET_DEPENDENCY_REQUIRED',
        message:
          'Resolve every sub-recipe to an effective approved version in this outlet before continuing.',
        missingSubRecipes: missing,
      });
    }
  }

  private async missingInventoryOutletAssignmentsForVersion(
    businessId: string,
    versionId: string,
    outletId: string,
  ) {
    const version = await this.version(businessId, versionId);
    const flat = await this.flattenVersion(
      businessId,
      version,
      new Set<string>(),
    );
    const itemIds = [...flat.keys()];
    if (!itemIds.length) {
      return [] as Array<{
        inventoryItemId: string;
        inventoryItemName: string;
      }>;
    }

    const [assignedRows, items] = await Promise.all([
      this.prisma.inventoryItemOutletSetting.findMany({
        where: {
          businessId,
          outletId,
          itemId: { in: itemIds },
          isActive: true,
        },
        select: { itemId: true },
      }),
      this.prisma.inventoryItem.findMany({
        where: {
          businessId,
          id: { in: itemIds },
          isActive: true,
          isTrashed: false,
        },
        select: { id: true, name: true },
      }),
    ]);
    const assigned = new Set(assignedRows.map((row) => row.itemId));
    const nameById = new Map(items.map((row) => [row.id, row.name]));

    return itemIds
      .filter((itemId) => !assigned.has(itemId))
      .map((itemId) => ({
        inventoryItemId: itemId,
        inventoryItemName: nameById.get(itemId) ?? itemId,
      }))
      .sort((a, b) => a.inventoryItemName.localeCompare(b.inventoryItemName));
  }

  private async assertVersionInventoryItemsAvailableInOutlet(
    businessId: string,
    versionId: string,
    outletId: string,
  ) {
    const missing = await this.missingInventoryOutletAssignmentsForVersion(
      businessId,
      versionId,
      outletId,
    );
    if (missing.length) {
      throw new ConflictException({
        code: 'RECIPE_INVENTORY_OUTLET_ASSIGNMENT_REQUIRED',
        message:
          'Set up the required Inventory items in the current outlet before using this Recipe here.',
        missingInventoryItems: missing,
        outletId,
      });
    }
  }

  private normalizedIdentityName(value: unknown) {
    return String(value ?? '')
      .normalize('NFKC')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private async authorizedExchangeSourceOutlets(
    businessId: string,
    currentOutletId: string,
    allowedSourceOutletIds: string[],
  ) {
    const allowed = [...new Set(
      allowedSourceOutletIds
        .map((value) => String(value ?? '').trim())
        .filter((value) => value && value !== currentOutletId),
    )];
    return allowed.length
      ? this.prisma.outlet.findMany({
          where: {
            businessId,
            status: 'ACTIVE',
            id: { in: allowed },
          },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      : [];
  }

  async outletExchangeCatalog(
    actor: Actor,
    currentOutletId: string,
    requestedSourceOutletId: string | null | undefined,
    allowedSourceOutletIds: string[],
  ) {
    const currentScope = await this.resolveCostScope(
      actor.businessId,
      'OUTLET',
      currentOutletId,
    );
    const sourceOutlets = await this.authorizedExchangeSourceOutlets(
      actor.businessId,
      currentOutletId,
      allowedSourceOutletIds,
    );
    const authorizedSourceIds = sourceOutlets.map((outlet) => outlet.id);
    const requested = String(requestedSourceOutletId ?? '').trim();
    if (requested && !authorizedSourceIds.includes(requested)) {
      throw new ForbiddenException(
        'The selected source outlet is outside your authorized work context.',
      );
    }
    const sourceOutletId = requested || authorizedSourceIds[0] || null;
    const sourceOutlet =
      sourceOutlets.find((outlet) => outlet.id === sourceOutletId) ?? null;

    if (!sourceOutletId || !sourceOutlet) {
      return {
        currentOutlet: { id: currentScope.outletId, name: currentScope.outletName },
        sourceOutlets,
        sourceOutlet: null,
        recipes: [],
        authority: 'LANE_B_RC_MO_2_R2B_LOCAL_VERSION_LIFECYCLE',
      };
    }

    const rows = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        r."id" AS "recipeId",
        r."recipeCode",
        r."status" AS "recipeStatus",
        srcRcoa."profileMode" AS "sourceProfileMode",
        srcRcoa."outletMenuItemId" AS "sourceOutletMenuItemId",
        srcRcoa."pinnedVersionId" AS "sourcePinnedVersionId",
        srcRcoa."activeOutletVersionId" AS "sourceActiveOutletVersionId",
        COALESCE(srcRcoa."outletMenuItemId", r."menuItemId") AS "sourceMenuItemId",
        smi."name" AS "name",
        sc."name" AS "categoryName",
        spd."name" AS "departmentName",
        srcMoa."priceOverride" AS "sourceSellingPrice",
        opv."id" AS "sourceOperationalVersionId",
        opv."versionNo" AS "sourceOperationalVersionNo",
        opv."scope" AS "sourceOperationalVersionScope",
        opv."outletVersionNo" AS "sourceOperationalOutletVersionNo",
        opv."status" AS "sourceOperationalVersionStatus",
        tgtRcoa."id" AS "targetRecipeAssignmentId",
        tgtRcoa."profileMode" AS "targetProfileMode",
        tgtRcoa."outletMenuItemId" AS "targetOutletMenuItemId",
        tgtRcoa."pinnedVersionId" AS "targetPinnedVersionId",
        tgtRcoa."sourceVersionId" AS "targetSourceVersionId",
        tgtRcoa."activeOutletVersionId" AS "targetActiveOutletVersionId",
        tmi."name" AS "targetMenuItemName",
        localActive."id" AS "targetLocalActiveVersionId",
        localActive."outletVersionNo" AS "targetLocalActiveVersionNo",
        localActive."sourceVersionId" AS "targetLocalActiveSourceVersionId",
        localWorking."id" AS "targetLocalWorkingVersionId",
        localWorking."status" AS "targetLocalWorkingStatus",
        localWorking."sourceVersionId" AS "targetLocalWorkingSourceVersionId",
        draft."id" AS "exchangeDraftId",
        draft."status" AS "exchangeDraftStatus",
        draft."recordVersion" AS "exchangeDraftVersion",
        draft."materializedVersionId" AS "exchangeMaterializedVersionId"
      FROM "RecipeCostingOutletAssignment" srcRcoa
      JOIN "RecipeCostingRecipe" r
        ON r."businessId" = srcRcoa."businessId"
       AND r."id" = srcRcoa."recipeId"
       AND r."status" <> 'ARCHIVED'
      JOIN "MenuItem" smi
        ON smi."businessId" = r."businessId"
       AND smi."id" = COALESCE(srcRcoa."outletMenuItemId", r."menuItemId")
       AND smi."isDeleted" = false
      JOIN "MenuItemOutletAssignment" srcMoa
        ON srcMoa."businessId" = r."businessId"
       AND srcMoa."menuItemId" = smi."id"
       AND srcMoa."outletId" = ${sourceOutletId}
       AND srcMoa."isAvailable" = true
      JOIN "RecipeCostingVersion" opv
        ON opv."businessId" = r."businessId"
       AND opv."recipeId" = r."id"
       AND opv."status" = 'APPROVED'
       AND opv."effectiveFromAt" IS NOT NULL
       AND opv."effectiveToAt" IS NULL
       AND (
         (srcRcoa."activeOutletVersionId" IS NOT NULL AND opv."id" = srcRcoa."activeOutletVersionId")
         OR
         (srcRcoa."activeOutletVersionId" IS NULL AND srcRcoa."profileMode" = 'PINNED_VERSION' AND srcRcoa."pinnedVersionId" IS NOT NULL AND opv."id" = srcRcoa."pinnedVersionId")
         OR
         (srcRcoa."activeOutletVersionId" IS NULL AND srcRcoa."profileMode" = 'FOLLOW_BUSINESS_STANDARD' AND opv."scope" = 'BUSINESS' AND opv."versionNo" = r."currentVersionNo")
       )
      LEFT JOIN "MenuCategory" sc ON sc."id" = smi."categoryId"
      LEFT JOIN "ProductionDepartment" spd ON spd."id" = smi."departmentId"
      LEFT JOIN "RecipeCostingOutletAssignment" tgtRcoa
        ON tgtRcoa."businessId" = r."businessId"
       AND tgtRcoa."recipeId" = r."id"
       AND tgtRcoa."outletId" = ${currentOutletId}
       AND tgtRcoa."isActive" = true
      LEFT JOIN "MenuItem" tmi
        ON tmi."businessId" = r."businessId"
       AND tmi."id" = tgtRcoa."outletMenuItemId"
      LEFT JOIN "RecipeCostingVersion" localActive
        ON localActive."id" = tgtRcoa."activeOutletVersionId"
       AND localActive."businessId" = r."businessId"
       AND localActive."recipeId" = r."id"
       AND localActive."scope" = 'OUTLET'
       AND localActive."outletId" = ${currentOutletId}
      LEFT JOIN LATERAL (
        SELECT v."id", v."status", v."sourceVersionId"
        FROM "RecipeCostingVersion" v
        WHERE v."businessId" = r."businessId"
          AND v."recipeId" = r."id"
          AND v."scope" = 'OUTLET'
          AND v."outletId" = ${currentOutletId}
          AND v."status" IN ('DRAFT','SUBMITTED')
        ORDER BY v."createdAt" DESC
        LIMIT 1
      ) localWorking ON TRUE
      LEFT JOIN LATERAL (
        SELECT d."id", d."status", d."recordVersion", d."materializedVersionId"
        FROM "RecipeCostingExchangeDraft" d
        WHERE d."businessId" = r."businessId"
          AND d."recipeId" = r."id"
          AND d."targetOutletId" = ${currentOutletId}
          AND d."status" IN ('DRAFT','READY','MATERIALIZED')
        ORDER BY d."updatedAt" DESC
        LIMIT 1
      ) draft ON TRUE
      WHERE srcRcoa."businessId" = ${actor.businessId}
        AND srcRcoa."outletId" = ${sourceOutletId}
        AND srcRcoa."isActive" = true
      ORDER BY smi."name" ASC
    `);

    return {
      currentOutlet: { id: currentScope.outletId, name: currentScope.outletName },
      sourceOutlets,
      sourceOutlet,
      recipes: rows.map((row) => {
        let exchangeState = 'NOT_USED_HERE';
        if (row.targetLocalWorkingVersionId) {
          exchangeState = row.targetLocalWorkingStatus === 'SUBMITTED'
            ? 'AWAITING_APPROVAL'
            : 'DRAFT_EXISTS';
        } else if (row.targetLocalActiveVersionId) {
          if (row.targetProfileMode === 'PINNED_VERSION') {
            exchangeState = 'PINNED';
          } else if (row.targetProfileMode === 'FOLLOW_BUSINESS_STANDARD') {
            exchangeState = row.targetLocalActiveSourceVersionId === row.sourceOperationalVersionId
              ? 'BUSINESS_STANDARD'
              : 'UPDATE_AVAILABLE';
          } else {
            exchangeState = row.targetLocalActiveSourceVersionId === row.sourceOperationalVersionId
              ? 'LOCAL_VARIANT'
              : 'UPDATE_AVAILABLE';
          }
        } else if (row.exchangeDraftId && row.exchangeDraftStatus !== 'MATERIALIZED') {
          exchangeState = 'SETUP_IN_PROGRESS';
        } else if (row.targetRecipeAssignmentId) {
          if (row.targetProfileMode === 'PINNED_VERSION') {
            exchangeState = row.targetPinnedVersionId === row.sourceOperationalVersionId
              ? 'PINNED'
              : 'UPDATE_AVAILABLE';
          } else if (row.targetProfileMode === 'FOLLOW_BUSINESS_STANDARD') {
            exchangeState = row.targetSourceVersionId === row.sourceOperationalVersionId
              ? 'BUSINESS_STANDARD'
              : 'UPDATE_AVAILABLE';
          } else {
            exchangeState = 'LOCAL_VARIANT';
          }
        }
        return { ...row, exchangeState, canConfigure: true };
      }),
      authority: 'LANE_B_RC_MO_2_R2B_LOCAL_VERSION_LIFECYCLE',
    };
  }

  private async requireExchangeSourceVersion(
    businessId: string,
    recipeId: string,
    sourceOutletId: string,
    sourceVersionId?: string | null,
  ) {
    const selectedId = String(sourceVersionId ?? '').trim() || null;
    const rows = await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
      SELECT v.*
      FROM "RecipeCostingOutletAssignment" rcoa
      JOIN "RecipeCostingRecipe" r
        ON r."businessId" = rcoa."businessId"
       AND r."id" = rcoa."recipeId"
      JOIN "RecipeCostingVersion" v
        ON v."businessId" = r."businessId"
       AND v."recipeId" = r."id"
      WHERE rcoa."businessId" = ${businessId}
        AND rcoa."recipeId" = ${recipeId}
        AND rcoa."outletId" = ${sourceOutletId}
        AND rcoa."isActive" = true
        AND v."status" IN ('APPROVED','RETIRED')
        AND v."versionNo" > 0
        AND (
          v."scope" = 'BUSINESS'
          OR (v."scope" = 'OUTLET' AND v."outletId" = ${sourceOutletId})
        )
        AND (${selectedId}::text IS NULL OR v."id" = ${selectedId})
      ORDER BY
        CASE
          WHEN rcoa."activeOutletVersionId" IS NOT NULL AND v."id" = rcoa."activeOutletVersionId" THEN 0
          WHEN rcoa."activeOutletVersionId" IS NULL AND rcoa."profileMode" = 'PINNED_VERSION' AND v."id" = rcoa."pinnedVersionId" THEN 0
          WHEN rcoa."activeOutletVersionId" IS NULL AND rcoa."profileMode" = 'FOLLOW_BUSINESS_STANDARD' AND v."scope" = 'BUSINESS' AND v."versionNo" = r."currentVersionNo" THEN 0
          ELSE 1
        END,
        CASE WHEN v."scope" = 'OUTLET' THEN 0 ELSE 1 END,
        v."versionNo" DESC,
        v."createdAt" DESC
      LIMIT 1
    `);
    if (!rows[0]) {
      throw new NotFoundException({
        code: 'RECIPE_EXCHANGE_SOURCE_VERSION_NOT_AVAILABLE',
        message: 'The selected Recipe version is not available from the source outlet.',
      });
    }
    return rows[0];
  }

  async outletExchangePlan(
    actor: Actor,
    currentOutletId: string,
    recipeId: string,
    sourceOutletIdRaw: string | null | undefined,
    sourceVersionIdRaw: string | null | undefined,
    allowedSourceOutletIds: string[],
  ) {
    const sourceOutlets = await this.authorizedExchangeSourceOutlets(
      actor.businessId,
      currentOutletId,
      allowedSourceOutletIds,
    );
    const sourceOutletId = String(sourceOutletIdRaw ?? '').trim();
    const sourceOutlet = sourceOutlets.find((row) => row.id === sourceOutletId);
    if (!sourceOutlet) {
      throw new ForbiddenException(
        'Choose an authorized source outlet for Recipe exchange.',
      );
    }

    const recipe = await this.recipe(actor.businessId, recipeId);
    const sourceVersion = await this.requireExchangeSourceVersion(
      actor.businessId,
      recipeId,
      sourceOutletId,
      sourceVersionIdRaw,
    );
    const flat = await this.flattenVersion(
      actor.businessId,
      sourceVersion,
      new Set<string>(),
    );
    const sourceComponents = await this.ingredients(actor.businessId, sourceVersion.id);
    const sourceItemIds = [...flat.keys()];
    const sourceSubRecipeIds = [...new Set(
      sourceComponents
        .filter((row) => row.componentType === 'SUB_RECIPE' && row.subRecipeId)
        .map((row) => String(row.subRecipeId)),
    )];
    const missingCurrentOutletSubRecipes =
      await this.missingOperationalSubRecipes(
        actor.businessId,
        sourceVersion.id,
        currentOutletId,
      );

    const [
      versions,
      sourceItems,
      destinationMenuItems,
      destinationInventoryItems,
      bindings,
      targetAssignment,
      openDraftRows,
    ] = await Promise.all([
      this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipeId}
          AND "status" IN ('APPROVED','RETIRED')
          AND "versionNo" > 0
          AND (
            "scope" = 'BUSINESS'
            OR ("scope" = 'OUTLET' AND "outletId" = ${sourceOutletId})
          )
        ORDER BY CASE WHEN "scope" = 'OUTLET' THEN 0 ELSE 1 END, "versionNo" DESC, "createdAt" DESC
      `),
      sourceItemIds.length
        ? this.prisma.inventoryItem.findMany({
            where: { businessId: actor.businessId, id: { in: sourceItemIds } },
            select: {
              id: true,
              name: true,
              stockUnitId: true,
              stockUnit: { select: { id: true, name: true, value: true } },
            },
          })
        : Promise.resolve([]),
      this.prisma.menuItemOutletAssignment.findMany({
        where: {
          businessId: actor.businessId,
          outletId: currentOutletId,
          menuItem: { isDeleted: false },
        },
        select: {
          menuItemId: true,
          isAvailable: true,
          showInPOS: true,
          priceOverride: true,
          menuItem: {
            select: {
              id: true,
              name: true,
              description: true,
              category: { select: { id: true, name: true } },
              department: { select: { id: true, name: true } },
            },
          },
        },
        orderBy: { menuItem: { name: 'asc' } },
      }),
      this.prisma.inventoryItem.findMany({
        where: {
          businessId: actor.businessId,
          isActive: true,
          isTrashed: false,
          outletSettings: {
            some: {
              businessId: actor.businessId,
              outletId: currentOutletId,
              isActive: true,
            },
          },
        },
        select: {
          id: true,
          name: true,
          stockUnitId: true,
          stockUnit: { select: { id: true, name: true, value: true } },
          category: { select: { id: true, name: true } },
          itemType: { select: { id: true, name: true } },
        },
        orderBy: { name: 'asc' },
        take: 1000,
      }),
      sourceItemIds.length
        ? this.prisma.$queryRaw<Array<{
            sourceInventoryItemId: string;
            destinationInventoryItemId: string;
            conversionFactor: Prisma.Decimal;
            yieldPercent: Prisma.Decimal;
            note: string | null;
            recordVersion: number;
          }>>(Prisma.sql`
            SELECT
              "sourceInventoryItemId",
              "destinationInventoryItemId",
              "conversionFactor",
              "yieldPercent",
              "note",
              "recordVersion"
            FROM "RecipeCostingIngredientBinding"
            WHERE "businessId" = ${actor.businessId}
              AND "outletId" = ${currentOutletId}
              AND "isActive" = true
              AND "sourceInventoryItemId" IN (${Prisma.join(sourceItemIds)})
          `)
        : Promise.resolve([]),
      this.prisma.recipeCostingOutletAssignment.findUnique({
        where: {
          businessId_recipeId_outletId: {
            businessId: actor.businessId,
            recipeId,
            outletId: currentOutletId,
          },
        },
      }),
      this.prisma.$queryRaw<any[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingExchangeDraft"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipeId}
          AND "targetOutletId" = ${currentOutletId}
          AND "status" IN ('DRAFT','READY','MATERIALIZED')
        ORDER BY "updatedAt" DESC
        LIMIT 1
      `),
    ]);

    const [sourceSubRecipes, targetSubRecipeAssignments] = await Promise.all([
      sourceSubRecipeIds.length
        ? this.prisma.$queryRaw<Array<{
            id: string;
            recipeCode: string;
            displayName: string;
          }>>(Prisma.sql`
            SELECT r."id", r."recipeCode", mi."name" AS "displayName"
            FROM "RecipeCostingRecipe" r
            JOIN "MenuItem" mi
              ON mi."businessId" = r."businessId"
             AND mi."id" = r."menuItemId"
            WHERE r."businessId" = ${actor.businessId}
              AND r."id" IN (${Prisma.join(sourceSubRecipeIds)})
          `)
        : Promise.resolve([]),
      sourceSubRecipeIds.length
        ? this.prisma.$queryRaw<Array<{ recipeId: string }>>(Prisma.sql`
            SELECT rcoa."recipeId"
            FROM "RecipeCostingOutletAssignment" rcoa
            WHERE rcoa."businessId" = ${actor.businessId}
              AND rcoa."outletId" = ${currentOutletId}
              AND rcoa."isActive" = true
              AND rcoa."recipeId" IN (${Prisma.join(sourceSubRecipeIds)})
          `)
        : Promise.resolve([]),
    ]);

    const destinationById = new Map(
      destinationInventoryItems.map((row) => [row.id, row] as const),
    );
    const bindingBySource = new Map(
      bindings.map((row) => [row.sourceInventoryItemId, row] as const),
    );
    const sourceById = new Map(sourceItems.map((row) => [row.id, row] as const));

    const ingredientRows = sourceItemIds.map((sourceInventoryItemId) => {
      const sourceItem = sourceById.get(sourceInventoryItemId);
      const direct = destinationById.get(sourceInventoryItemId);
      const binding = bindingBySource.get(sourceInventoryItemId);
      const bound = binding
        ? destinationById.get(binding.destinationInventoryItemId)
        : null;
      const sourceName = sourceItem?.name ?? sourceInventoryItemId;
      const normalized = this.normalizedIdentityName(sourceName);
      const suggestions = destinationInventoryItems
        .filter((row) => row.id !== sourceInventoryItemId)
        .map((row) => {
          const candidate = this.normalizedIdentityName(row.name);
          const exactName = Boolean(normalized && candidate === normalized);
          const similarName = Boolean(
            normalized &&
              candidate &&
              !exactName &&
              (candidate.includes(normalized) || normalized.includes(candidate)),
          );
          return { row, exactName, similarName };
        })
        .filter((entry) => entry.exactName || entry.similarName)
        .sort((a, b) => Number(b.exactName) - Number(a.exactName))
        .slice(0, 5)
        .map((entry) => ({
          id: entry.row.id,
          name: entry.row.name,
          stockUnitId: entry.row.stockUnitId,
          stockUnit: entry.row.stockUnit,
          confidence: entry.exactName ? 'EXACT_NAME_SUGGESTION' : 'SIMILAR_NAME_SUGGESTION',
        }));

      return {
        sourceInventoryItemId,
        sourceInventoryItemName: sourceName,
        sourceStockUnitId: sourceItem?.stockUnitId ?? null,
        sourceStockUnit: sourceItem?.stockUnit ?? null,
        sourceQuantity: flat.get(sourceInventoryItemId)?.toFixed(6) ?? '0',
        resolution: direct
          ? 'AUTO_SAME_ID'
          : bound
            ? 'CONFIRMED_BINDING'
            : 'MAPPING_REQUIRED',
        destinationInventoryItemId: direct?.id ?? bound?.id ?? null,
        destinationInventoryItemName: direct?.name ?? bound?.name ?? null,
        conversionFactor: direct
          ? '1'
          : binding?.conversionFactor?.toString() ?? '1',
        yieldPercent: direct
          ? '100'
          : binding?.yieldPercent?.toString() ?? '100',
        confirmationRequired: !direct,
        suggestions,
      };
    });

    const ingredientBySource = new Map(
      ingredientRows.map((row) => [row.sourceInventoryItemId, row] as const),
    );
    const sourceSubRecipeById = new Map(
      sourceSubRecipes.map((row) => [row.id, row] as const),
    );
    const targetSubRecipeIds = new Set(
      targetSubRecipeAssignments.map((row) => row.recipeId),
    );
    const componentRows = sourceComponents.map((component) => {
      if (component.componentType === 'INVENTORY_ITEM') {
        const sourceInventoryItemId = String(component.inventoryItemId ?? '');
        const mapped = ingredientBySource.get(sourceInventoryItemId);
        return {
          sourceComponentId: component.id,
          componentType: 'INVENTORY_ITEM',
          sourceInventoryItemId,
          sourceInventoryItemName:
            mapped?.sourceInventoryItemName ??
            sourceById.get(sourceInventoryItemId)?.name ??
            sourceInventoryItemId,
          sourceSubRecipeId: null,
          sourceSubRecipeVersionId: null,
          sourceSubRecipeVersionNo: null,
          sourceSubRecipeName: null,
          destinationInventoryItemId: mapped?.destinationInventoryItemId ?? null,
          destinationSubRecipeId: null,
          quantity: component.quantity.toString(),
          unitId: component.unitId,
          unitLabel: component.unitLabel,
          wastePercent: component.wastePercent.toString(),
          conversionFactor: mapped?.conversionFactor ?? '1',
          yieldPercent: mapped?.yieldPercent ?? '100',
          confirmed: mapped?.resolution !== 'MAPPING_REQUIRED',
          resolution: mapped?.resolution ?? 'MAPPING_REQUIRED',
          suggestions: mapped?.suggestions ?? [],
          note: component.note,
        };
      }

      const sourceSubRecipeId = String(component.subRecipeId ?? '');
      const subRecipe = sourceSubRecipeById.get(sourceSubRecipeId);
      const availableHere = Boolean(
        sourceSubRecipeId && targetSubRecipeIds.has(sourceSubRecipeId),
      );
      return {
        sourceComponentId: component.id,
        componentType: 'SUB_RECIPE',
        sourceInventoryItemId: null,
        sourceInventoryItemName: null,
        sourceSubRecipeId,
        sourceSubRecipeVersionId: component.subRecipeVersionId,
        sourceSubRecipeVersionNo: component.subRecipeVersionNo ?? null,
        sourceSubRecipeName:
          subRecipe?.displayName ?? subRecipe?.recipeCode ?? sourceSubRecipeId,
        destinationInventoryItemId: null,
        destinationSubRecipeId: availableHere ? sourceSubRecipeId : null,
        quantity: component.quantity.toString(),
        unitId: component.unitId,
        unitLabel: component.unitLabel,
        wastePercent: component.wastePercent.toString(),
        conversionFactor: '1',
        yieldPercent: '100',
        confirmed: availableHere,
        resolution: availableHere ? 'AUTO_SAME_RECIPE' : 'SUB_RECIPE_REQUIRED',
        suggestions: [],
        note: component.note,
      };
    });

    const currentBusinessVersion = versions.find(
      (row) => row.scope === 'BUSINESS' && row.versionNo === recipe.currentVersionNo,
    ) ?? null;
    const selectedSourceVersion = versions.find((row) => row.id === sourceVersion.id) ?? sourceVersion;
    const draft = openDraftRows[0] ?? null;
    const draftAuthoring = this.exchangeAuthoringPayload(draft?.ingredientMappings);

    return {
      recipe: {
        id: recipe.id,
        recipeCode: recipe.recipeCode,
        businessMenuItemId: recipe.menuItemId,
        businessCurrentVersionId: currentBusinessVersion?.id ?? null,
        businessCurrentVersionNo: currentBusinessVersion?.versionNo ?? null,
      },
      sourceOutlet,
      currentOutlet: await this.resolveCostScope(
        actor.businessId,
        'OUTLET',
        currentOutletId,
      ),
      sourceVersion: selectedSourceVersion,
      sourceFormula: {
        outputQuantity: sourceVersion.outputQuantity.toString(),
        outputUnitId: sourceVersion.outputUnitId,
        outputUnitLabel: sourceVersion.outputUnitLabel,
        portionCount: sourceVersion.portionCount.toString(),
        preparationLossPercent: sourceVersion.preparationLossPercent.toString(),
        notes: this.importedText(sourceVersion.notes),
      },
      versions: versions.map((row) => ({
        id: row.id,
        versionNo: row.versionNo,
        status: row.status,
        effectiveFromAt: row.effectiveFromAt,
        effectiveToAt: row.effectiveToAt,
        approvedAt: row.approvedAt,
        notes: row.notes,
        scope: row.scope,
        outletId: row.outletId,
        outletVersionNo: row.outletVersionNo,
        sourceVersionId: row.sourceVersionId,
        isBusinessCurrent: row.scope === 'BUSINESS' && row.versionNo === recipe.currentVersionNo,
        isSourceOutletLocal: row.scope === 'OUTLET' && row.outletId === sourceOutletId,
      })),
      targetAssignment: targetAssignment
        ? {
            id: targetAssignment.id,
            isActive: targetAssignment.isActive,
            profileMode: (targetAssignment as any).profileMode,
            outletMenuItemId: (targetAssignment as any).outletMenuItemId,
            pinnedVersionId: (targetAssignment as any).pinnedVersionId,
            sourceVersionId: (targetAssignment as any).sourceVersionId,
            sourceOutletId: targetAssignment.sourceOutletId,
            activeOutletVersionId: (targetAssignment as any).activeOutletVersionId,
            recordVersion: targetAssignment.recordVersion,
          }
        : null,
      destinationMenuItems: destinationMenuItems.map((row) => ({
        id: row.menuItem.id,
        name: row.menuItem.name,
        description: row.menuItem.description,
        categoryName: row.menuItem.category?.name ?? null,
        departmentName: row.menuItem.department?.name ?? null,
        isAvailable: row.isAvailable,
        showInPOS: row.showInPOS,
        sellingPrice: row.priceOverride,
      })),
      destinationInventoryItems: await Promise.all(destinationInventoryItems.map(async (row) => ({
        id: row.id,
        name: row.name,
        stockUnitId: row.stockUnitId,
        stockUnit: row.stockUnit,
        categoryName: row.category?.name ?? null,
        itemTypeName: row.itemType?.name ?? null,
        allowedRecipeUnitIds: await this.compatibleRecipeUnitIds(actor.businessId, row.id),
      }))),
      ingredients: ingredientRows,
      components: componentRows,
      missingCurrentOutletSubRecipes,
      draft,
      draftAuthoring,
      localWorkingVersion: await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipeId}
          AND "scope" = 'OUTLET'
          AND "outletId" = ${currentOutletId}
          AND "status" IN ('DRAFT','SUBMITTED')
        ORDER BY "createdAt" DESC
        LIMIT 1
      `).then((rows) => rows[0] ?? null),
      readiness: {
        menuMapped: Boolean(
          draft?.destinationMenuItemId ?? (targetAssignment as any)?.outletMenuItemId,
        ),
        ingredientMappingsComplete: ingredientRows.every(
          (row) => row.resolution !== 'MAPPING_REQUIRED',
        ),
        subRecipesReady: missingCurrentOutletSubRecipes.length === 0,
      },
      authority: {
        menu: 'LANE_A_CURRENT_OUTLET_MENU_ASSIGNMENT_READ_AUTHORITY',
        inventory: 'LANE_C_CURRENT_OUTLET_INVENTORY_ITEM_ASSIGNMENT_READ_AUTHORITY',
        recipe: 'LANE_B_RC_MO_2_R2B_IMPORT_AUTHORING',
        nameMatching: 'SUGGESTION_ONLY_NEVER_IDENTITY_AUTHORITY',
      },
    };
  }

  private async validateExchangeMenu(
    businessId: string,
    outletId: string,
    menuItemId: string | null | undefined,
    requireAvailable: boolean,
  ) {
    const cleanMenuItemId = String(menuItemId ?? '').trim();
    if (!cleanMenuItemId) return null;
    const assignment = await this.prisma.menuItemOutletAssignment.findFirst({
      where: {
        businessId,
        outletId,
        menuItemId: cleanMenuItemId,
        menuItem: { isDeleted: false },
      },
      select: {
        id: true,
        isAvailable: true,
        showInPOS: true,
        priceOverride: true,
        menuItem: { select: { id: true, name: true } },
      },
    });
    if (!assignment) {
      throw new BadRequestException({
        code: 'RECIPE_EXCHANGE_DESTINATION_MENU_REQUIRED',
        message: 'Choose a Menu item that is assigned to the current outlet.',
      });
    }
    if (requireAvailable && !assignment.isAvailable) {
      throw new ConflictException({
        code: 'RECIPE_EXCHANGE_DESTINATION_MENU_UNAVAILABLE',
        message: 'The selected destination Menu item is currently unavailable.',
      });
    }
    return assignment;
  }

  private async validateExchangeMappings(
    businessId: string,
    outletId: string,
    sourceVersion: VersionRow,
    mappings: SaveRecipeCostingExchangeDraftDto['ingredientMappings'],
    requireComplete: boolean,
  ) {
    const flat = await this.flattenVersion(businessId, sourceVersion, new Set<string>());
    const sourceIds = [...flat.keys()];
    const assignedRows = sourceIds.length
      ? await this.prisma.inventoryItemOutletSetting.findMany({
          where: {
            businessId,
            outletId,
            itemId: { in: sourceIds },
            isActive: true,
          },
          select: { itemId: true },
        })
      : [];
    const assignedDirect = new Set(assignedRows.map((row) => row.itemId));
    const bySource = new Map(
      (mappings ?? []).map((row) => [String(row.sourceInventoryItemId), row] as const),
    );
    const normalized: Array<{
      sourceInventoryItemId: string;
      destinationInventoryItemId: string;
      conversionFactor: Prisma.Decimal;
      yieldPercent: Prisma.Decimal;
      confirmed: boolean;
      note: string | null;
      automatic: boolean;
    }> = [];
    const missing: string[] = [];

    for (const sourceInventoryItemId of sourceIds) {
      const mapping = bySource.get(sourceInventoryItemId);
      if (!mapping?.destinationInventoryItemId && assignedDirect.has(sourceInventoryItemId)) {
        normalized.push({
          sourceInventoryItemId,
          destinationInventoryItemId: sourceInventoryItemId,
          conversionFactor: new Prisma.Decimal(1),
          yieldPercent: new Prisma.Decimal(100),
          confirmed: true,
          note: null,
          automatic: true,
        });
        continue;
      }
      if (!mapping?.destinationInventoryItemId) {
        missing.push(sourceInventoryItemId);
        continue;
      }
      const destinationSetting =
        await this.prisma.inventoryItemOutletSetting.findFirst({
          where: {
            businessId,
            outletId,
            itemId: String(mapping.destinationInventoryItemId),
            isActive: true,
            item: { isActive: true, isTrashed: false },
          },
          select: { itemId: true },
        });
      if (!destinationSetting) {
        throw new BadRequestException({
          code: 'RECIPE_EXCHANGE_DESTINATION_INVENTORY_NOT_ASSIGNED',
          message: 'A mapped Inventory item is not assigned to the current outlet.',
          sourceInventoryItemId,
          destinationInventoryItemId: mapping.destinationInventoryItemId,
        });
      }
      if (mapping.confirmed !== true) {
        if (requireComplete) {
          throw new BadRequestException({
            code: 'RECIPE_EXCHANGE_MAPPING_CONFIRMATION_REQUIRED',
            message: 'Confirm each different Inventory-item mapping before it becomes authority.',
            sourceInventoryItemId,
            destinationInventoryItemId: mapping.destinationInventoryItemId,
          });
        }
        missing.push(sourceInventoryItemId);
        continue;
      }
      const conversionFactor = this.decimal(mapping.conversionFactor);
      const yieldPercent = this.decimal(mapping.yieldPercent);
      if (conversionFactor.lte(0) || yieldPercent.lte(0) || yieldPercent.gt(100)) {
        throw new BadRequestException(
          'Ingredient mapping conversion factor must be positive and yield must be between 0 and 100.',
        );
      }
      normalized.push({
        sourceInventoryItemId,
        destinationInventoryItemId: String(mapping.destinationInventoryItemId),
        conversionFactor,
        yieldPercent,
        confirmed: true,
        note: this.clean(mapping.note),
        automatic: false,
      });
    }

    if (requireComplete && missing.length) {
      throw new ConflictException({
        code: 'RECIPE_EXCHANGE_INGREDIENT_MAPPING_INCOMPLETE',
        message: 'Map every required ingredient before applying this Recipe to the outlet.',
        missingSourceInventoryItemIds: missing,
      });
    }
    return { normalized, missing, flat };
  }

  private exchangeAuthoringPayload(value: unknown) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return {
        schemaVersion: 1,
        formula: null as any,
        components: [] as any[],
        legacyIngredientMappings: Array.isArray(value) ? value : [],
      };
    }
    const row = value as Record<string, any>;
    return {
      schemaVersion: Number(row.schemaVersion ?? 2),
      formula: row.formula && typeof row.formula === 'object' ? row.formula : null,
      components: Array.isArray(row.components) ? row.components : [],
      legacyIngredientMappings: Array.isArray(row.ingredientMappings)
        ? row.ingredientMappings
        : [],
    };
  }

  private async validateExchangeAuthoring(
    businessId: string,
    outletId: string,
    recipeId: string,
    sourceVersion: VersionRow,
    dto: SaveRecipeCostingExchangeDraftDto,
  ) {
    const sourceComponents = await this.ingredients(businessId, sourceVersion.id);
    const sourceComponentIds = new Set(sourceComponents.map((row) => row.id));
    const sourceById = new Map(sourceComponents.map((row) => [row.id, row] as const));
    const formula = dto.formula
      ? {
          outputQuantity: this.decimal(dto.formula.outputQuantity),
          outputUnitId: this.clean(dto.formula.outputUnitId),
          outputUnitLabel: this.clean(dto.formula.outputUnitLabel),
          portionCount: this.decimal(dto.formula.portionCount),
          preparationLossPercent: this.decimal(dto.formula.preparationLossPercent),
          notes: this.importedText(dto.formula.notes),
        }
      : {
          outputQuantity: sourceVersion.outputQuantity,
          outputUnitId: sourceVersion.outputUnitId,
          outputUnitLabel: sourceVersion.outputUnitLabel,
          portionCount: sourceVersion.portionCount,
          preparationLossPercent: sourceVersion.preparationLossPercent,
          notes: this.importedText(sourceVersion.notes),
        };

    if (formula.outputQuantity.lte(0) || formula.portionCount.lte(0)) {
      throw new BadRequestException('Imported Recipe batch and portion quantities must be positive.');
    }
    if (formula.preparationLossPercent.lt(0) || formula.preparationLossPercent.gte(100)) {
      throw new BadRequestException('Imported Recipe preparation loss must be between 0 and 99.9999%.');
    }
    if (formula.outputUnitId) {
      const unit = await this.prisma.inventoryUnit.findFirst({
        where: { id: formula.outputUnitId, businessId, isActive: true },
        select: { id: true },
      });
      if (!unit) throw new BadRequestException('Imported Recipe batch unit is not available.');
    }

    const components = dto.components ?? [];
    const normalizedComponents: any[] = [];
    const incomplete: Array<{ index: number; reason: string }> = [];

    for (let index = 0; index < components.length; index += 1) {
      const component = components[index];
      const sourceComponentId = this.clean(component.sourceComponentId);
      if (sourceComponentId && !sourceComponentIds.has(sourceComponentId)) {
        throw new BadRequestException({
          code: 'RECIPE_EXCHANGE_SOURCE_COMPONENT_INVALID',
          message: 'An imported component no longer belongs to the selected source Recipe version.',
          sourceComponentId,
        });
      }
      const sourceComponent = sourceComponentId ? sourceById.get(sourceComponentId) ?? null : null;
      const quantity = this.decimal(component.quantity);
      const wastePercent = this.decimal(component.wastePercent ?? 0);
      if (quantity.lte(0)) {
        throw new BadRequestException('Every imported Recipe component requires a positive quantity.');
      }
      if (wastePercent.lt(0) || wastePercent.gte(100)) {
        throw new BadRequestException('Component waste must be between 0 and 99.9999%.');
      }
      const unitId = this.clean(component.unitId);
      const unitLabel = this.clean(component.unitLabel);
      if (unitId) {
        const unit = await this.prisma.inventoryUnit.findFirst({
          where: { id: unitId, businessId, isActive: true },
          select: { id: true },
        });
        if (!unit) throw new BadRequestException('A selected Recipe UOM is not available.');
      }
      if (!unitId && !unitLabel) {
        incomplete.push({ index, reason: 'RECIPE_UOM_REQUIRED' });
      }

      if (component.componentType === 'INVENTORY_ITEM') {
        const destinationInventoryItemId = this.clean(component.destinationInventoryItemId);
        const sourceInventoryItemId =
          this.clean(component.sourceInventoryItemId) ?? sourceComponent?.inventoryItemId ?? null;
        let destination: { id: string; stockUnitId: string | null } | null = null;
        if (destinationInventoryItemId) {
          destination = await this.prisma.inventoryItem.findFirst({
            where: {
              id: destinationInventoryItemId,
              businessId,
              isActive: true,
              isTrashed: false,
              outletSettings: {
                some: { businessId, outletId, isActive: true },
              },
            },
            select: { id: true, stockUnitId: true },
          });
          if (!destination) {
            throw new BadRequestException({
              code: 'RECIPE_EXCHANGE_DESTINATION_INVENTORY_NOT_ASSIGNED',
              message: 'A selected component is not assigned to the current outlet Inventory.',
              destinationInventoryItemId,
            });
          }
          if (!destination.stockUnitId) {
            incomplete.push({ index, reason: 'DESTINATION_STOCK_UOM_REQUIRED' });
          } else if (unitId) {
            try {
              await this.conversionFactor(
                businessId,
                unitId,
                destination.stockUnitId,
                destination.id,
              );
            } catch {
              incomplete.push({ index, reason: 'RECIPE_UOM_CONVERSION_REQUIRED' });
            }
          }
        } else {
          incomplete.push({ index, reason: 'DESTINATION_INVENTORY_REQUIRED' });
        }
        const conversionFactor = this.decimal(component.conversionFactor ?? 1);
        const yieldPercent = this.decimal(component.yieldPercent ?? 100);
        if (conversionFactor.lte(0) || yieldPercent.lte(0) || yieldPercent.gt(100)) {
          throw new BadRequestException('Component conversion must be positive and yield must be between 0 and 100%.');
        }
        const automaticSameIdentity = Boolean(
          sourceInventoryItemId &&
          destinationInventoryItemId &&
          sourceInventoryItemId === destinationInventoryItemId,
        );
        const confirmed = automaticSameIdentity || component.confirmed === true;
        if (destinationInventoryItemId && !confirmed) {
          incomplete.push({ index, reason: 'DESTINATION_MAPPING_CONFIRMATION_REQUIRED' });
        }
        normalizedComponents.push({
          sourceComponentId,
          componentType: 'INVENTORY_ITEM',
          sourceInventoryItemId,
          sourceSubRecipeId: null,
          sourceSubRecipeVersionId: null,
          destinationInventoryItemId,
          destinationSubRecipeId: null,
          destinationSubRecipeVersionId: null,
          quantity: quantity.toString(),
          unitId,
          unitLabel,
          wastePercent: wastePercent.toString(),
          conversionFactor: conversionFactor.toString(),
          yieldPercent: yieldPercent.toString(),
          confirmed,
          note: this.importedText(component.note),
        });
      } else {
        const destinationSubRecipeId = this.clean(component.destinationSubRecipeId);
        let destinationSubRecipeVersionId: string | null = null;
        if (destinationSubRecipeId) {
          if (destinationSubRecipeId === recipeId) {
            throw new BadRequestException('A Recipe cannot use itself as a sub-recipe.');
          }
          const operational = await this.operationalVersionForOutlet(
            businessId,
            destinationSubRecipeId,
            outletId,
          );
          if (!operational) {
            incomplete.push({ index, reason: 'DESTINATION_SUB_RECIPE_EFFECTIVE_VERSION_REQUIRED' });
          } else {
            destinationSubRecipeVersionId = operational.id;
          }
        } else {
          incomplete.push({ index, reason: 'DESTINATION_SUB_RECIPE_REQUIRED' });
        }
        normalizedComponents.push({
          sourceComponentId,
          componentType: 'SUB_RECIPE',
          sourceInventoryItemId: null,
          sourceSubRecipeId:
            this.clean(component.sourceSubRecipeId) ?? sourceComponent?.subRecipeId ?? null,
          sourceSubRecipeVersionId:
            this.clean(component.sourceSubRecipeVersionId) ?? sourceComponent?.subRecipeVersionId ?? null,
          destinationInventoryItemId: null,
          destinationSubRecipeId,
          destinationSubRecipeVersionId,
          quantity: quantity.toString(),
          unitId,
          unitLabel,
          wastePercent: wastePercent.toString(),
          conversionFactor: '1',
          yieldPercent: '100',
          confirmed: Boolean(destinationSubRecipeVersionId),
          note: this.importedText(component.note),
        });
      }
    }

    if (dto.components && dto.components.length === 0) {
      incomplete.push({ index: -1, reason: 'AT_LEAST_ONE_COMPONENT_REQUIRED' });
    }

    return {
      complete:
        Boolean(formula.outputUnitId || formula.outputUnitLabel) &&
        normalizedComponents.length > 0 &&
        incomplete.length === 0,
      incomplete,
      normalizedFormula: {
        outputQuantity: formula.outputQuantity.toString(),
        outputUnitId: formula.outputUnitId,
        outputUnitLabel: formula.outputUnitLabel,
        portionCount: formula.portionCount.toString(),
        preparationLossPercent: formula.preparationLossPercent.toString(),
        notes: formula.notes,
      },
      normalizedComponents,
    };
  }

  async saveOutletExchangeDraft(
    actor: Actor,
    currentOutletId: string,
    recipeId: string,
    dto: SaveRecipeCostingExchangeDraftDto,
    allowedSourceOutletIds: string[],
  ) {
    const sourceOutlets = await this.authorizedExchangeSourceOutlets(
      actor.businessId,
      currentOutletId,
      allowedSourceOutletIds,
    );
    if (!sourceOutlets.some((row) => row.id === dto.sourceOutletId)) {
      throw new ForbiddenException('The selected source outlet is not authorized.');
    }
    await this.recipe(actor.businessId, recipeId);
    const sourceVersion = await this.requireExchangeSourceVersion(
      actor.businessId,
      recipeId,
      dto.sourceOutletId,
      dto.sourceVersionId,
    );
    if (dto.profileMode === 'FOLLOW_BUSINESS_STANDARD') {
      const businessCurrent = await this.approvedVersionForRecipe(
        actor.businessId,
        recipeId,
      );
      if (sourceVersion.scope !== 'BUSINESS' || sourceVersion.id !== businessCurrent.id) {
        throw new BadRequestException({
          code: 'RECIPE_EXCHANGE_FOLLOW_STANDARD_REQUIRES_CURRENT_BUSINESS_VERSION',
          message:
            'Follow Business standard can only use the current approved Business Recipe version. Use exact version or Outlet variant for other sources.',
          selectedSourceVersionId: sourceVersion.id,
          businessCurrentVersionId: businessCurrent.id,
        });
      }
    }
    await this.validateExchangeMenu(
      actor.businessId,
      currentOutletId,
      dto.destinationMenuItemId,
      false,
    );
    const hasAuthoringPayload = Boolean(dto.formula || dto.components);
    const authoringCheck = hasAuthoringPayload
      ? await this.validateExchangeAuthoring(
          actor.businessId,
          currentOutletId,
          recipeId,
          sourceVersion,
          dto,
        )
      : null;
    const mappingCheck = !hasAuthoringPayload
      ? await this.validateExchangeMappings(
          actor.businessId,
          currentOutletId,
          sourceVersion,
          dto.ingredientMappings ?? [],
          false,
        )
      : null;
    const sourceComponents = hasAuthoringPayload
      ? await this.ingredients(actor.businessId, sourceVersion.id)
      : [];
    const customized = Boolean(
      authoringCheck &&
      this.exchangeAuthoringCustomized(sourceVersion, sourceComponents, authoringCheck),
    );
    const effectiveProfileMode = customized ? 'OUTLET_VARIANT' : dto.profileMode;
    const status =
      dto.destinationMenuItemId &&
      (authoringCheck ? authoringCheck.complete : mappingCheck?.missing.length === 0)
        ? 'READY'
        : 'DRAFT';
    const mappingJson = this.json(
      authoringCheck
        ? {
            schemaVersion: 3,
            formula: authoringCheck.normalizedFormula,
            components: authoringCheck.normalizedComponents,
            ingredientMappings: dto.ingredientMappings ?? [],
            customized,
          }
        : dto.ingredientMappings ?? [],
    );

    const rows = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT *
      FROM "RecipeCostingExchangeDraft"
      WHERE "businessId" = ${actor.businessId}
        AND "recipeId" = ${recipeId}
        AND "targetOutletId" = ${currentOutletId}
        AND "status" IN ('DRAFT','READY')
      ORDER BY "updatedAt" DESC
      LIMIT 1
    `);
    const existing = rows[0] ?? null;
    if (
      existing &&
      dto.expectedDraftVersion &&
      Number(existing.recordVersion) !== Number(dto.expectedDraftVersion)
    ) {
      throw new ConflictException(
        'Recipe exchange setup changed. Refresh before saving again.',
      );
    }
    const draftId = existing?.id ?? randomUUID();
    if (existing) {
      await this.prisma.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingExchangeDraft"
        SET "sourceOutletId" = ${dto.sourceOutletId},
            "sourceVersionId" = ${dto.sourceVersionId},
            "destinationMenuItemId" = ${this.clean(dto.destinationMenuItemId)},
            "profileMode" = ${effectiveProfileMode}::"RecipeCostingOutletProfileMode",
            "status" = ${status}::"RecipeCostingExchangeStatus",
            "ingredientMappings" = ${mappingJson}::jsonb,
            "reason" = ${this.clean(dto.reason)},
            "updatedByUserId" = ${actor.userId},
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${draftId}
          AND "businessId" = ${actor.businessId}
      `);
    } else {
      await this.prisma.$executeRaw(Prisma.sql`
        INSERT INTO "RecipeCostingExchangeDraft"
          ("id","businessId","recipeId","sourceOutletId","targetOutletId",
           "sourceVersionId","destinationMenuItemId","profileMode","status",
           "ingredientMappings","reason","recordVersion","createdByUserId",
           "updatedByUserId","createdAt","updatedAt")
        VALUES
          (${draftId}, ${actor.businessId}, ${recipeId}, ${dto.sourceOutletId},
           ${currentOutletId}, ${dto.sourceVersionId}, ${this.clean(dto.destinationMenuItemId)},
           ${effectiveProfileMode}::"RecipeCostingOutletProfileMode",
           ${status}::"RecipeCostingExchangeStatus", ${mappingJson}::jsonb,
           ${this.clean(dto.reason)}, 1, ${actor.userId}, ${actor.userId},
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);
    }

    const savedRows = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT * FROM "RecipeCostingExchangeDraft"
      WHERE "id" = ${draftId} AND "businessId" = ${actor.businessId}
      LIMIT 1
    `);
    return {
      ...savedRows[0],
      requestedProfileMode: dto.profileMode,
      effectiveProfileMode,
      customized,
      authoringReady: status === 'READY',
      authoringIncomplete: authoringCheck?.incomplete ?? [],
      authority: 'LANE_B_RC_MO_2_R2B_IMPORT_AUTHORING',
      operationalMutationPerformed: false,
    };
  }

  async createOutletDraftFromExchange(
    actor: Actor,
    currentOutletId: string,
    recipeId: string,
    dto: SaveRecipeCostingExchangeDraftDto,
    allowedSourceOutletIds: string[],
  ) {
    const sourceOutlets = await this.authorizedExchangeSourceOutlets(
      actor.businessId,
      currentOutletId,
      allowedSourceOutletIds,
    );
    if (!sourceOutlets.some((row) => row.id === dto.sourceOutletId)) {
      throw new ForbiddenException('The selected source outlet is not authorized.');
    }
    const recipe = await this.ensureRecipeWritable(actor.businessId, recipeId);
    const sourceVersion = await this.requireExchangeSourceVersion(
      actor.businessId,
      recipeId,
      dto.sourceOutletId,
      dto.sourceVersionId,
    );
    const menuAssignment = await this.validateExchangeMenu(
      actor.businessId,
      currentOutletId,
      dto.destinationMenuItemId,
      true,
    );
    if (!menuAssignment?.menuItem?.id) {
      throw new ConflictException({
        code: 'RECIPE_EXCHANGE_DESTINATION_MENU_REQUIRED',
        message: 'Choose an operational destination Menu item before creating the outlet draft.',
      });
    }

    const authoring = await this.validateExchangeAuthoring(
      actor.businessId,
      currentOutletId,
      recipeId,
      sourceVersion,
      dto,
    );
    if (!authoring.complete) {
      throw new ConflictException({
        code: 'RECIPE_EXCHANGE_IMPORT_FORMULA_INCOMPLETE',
        message: 'Complete the imported Recipe formula, mappings, UOM conversions and sub-recipe dependencies before creating the outlet draft.',
        incomplete: authoring.incomplete,
      });
    }
    const sourceComponents = await this.ingredients(actor.businessId, sourceVersion.id);
    const customized = this.exchangeAuthoringCustomized(
      sourceVersion,
      sourceComponents,
      authoring,
    );
    const effectiveProfileMode = customized ? 'OUTLET_VARIANT' : dto.profileMode;
    if (effectiveProfileMode === 'FOLLOW_BUSINESS_STANDARD') {
      const businessCurrent = await this.approvedVersionForRecipe(actor.businessId, recipeId);
      if (sourceVersion.scope !== 'BUSINESS' || sourceVersion.id !== businessCurrent.id) {
        throw new ConflictException({
          code: 'RECIPE_EXCHANGE_FOLLOW_STANDARD_REQUIRES_CURRENT_BUSINESS_VERSION',
          message: 'Follow Business standard requires the current approved Business Recipe version.',
        });
      }
    }

    const existingWorking = await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
      SELECT *
      FROM "RecipeCostingVersion"
      WHERE "businessId" = ${actor.businessId}
        AND "recipeId" = ${recipeId}
        AND "scope" = 'OUTLET'
        AND "outletId" = ${currentOutletId}
        AND "status" IN ('DRAFT','SUBMITTED')
      ORDER BY "createdAt" DESC
      LIMIT 1
    `);
    if (existingWorking[0]) {
      return {
        ...(await this.detail(actor.businessId, recipeId, { outletId: currentOutletId })),
        createdVersionId: existingWorking[0].id,
        created: false,
        continuedExistingDraft: true,
        authority: 'LANE_B_RC_MO_2_R2B_OUTLET_DRAFT',
      };
    }

    const scheduledBlocker = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id"
      FROM "RecipeCostingVersion"
      WHERE "businessId" = ${actor.businessId}
        AND "recipeId" = ${recipeId}
        AND "scope" = 'OUTLET'
        AND "outletId" = ${currentOutletId}
        AND "status" = 'APPROVED'
        AND "effectiveFromAt" IS NULL
        AND "scheduledEffectiveAt" IS NOT NULL
      LIMIT 1
    `);
    if (scheduledBlocker[0]) {
      throw new ConflictException(
        'Finish or cancel the currently scheduled outlet Recipe version before creating another outlet draft.',
      );
    }

    // Persist/resume the Exchange setup first so the exact authoring payload is auditable.
    const savedDraft = await this.saveOutletExchangeDraft(
      actor,
      currentOutletId,
      recipeId,
      { ...dto, profileMode: effectiveProfileMode },
      allowedSourceOutletIds,
    );
    if (!savedDraft?.authoringReady) {
      throw new ConflictException({
        code: 'RECIPE_EXCHANGE_IMPORT_FORMULA_INCOMPLETE',
        message: 'The import setup is not ready to become an outlet Recipe draft.',
        incomplete: savedDraft?.authoringIncomplete ?? [],
      });
    }

    const exchangeDraftId = String(savedDraft.id ?? '').trim();
    if (!exchangeDraftId) {
      throw new ConflictException('Recipe Exchange draft authority is unavailable.');
    }
    const versionId = randomUUID();
    const destinationMenuItemId = String(dto.destinationMenuItemId ?? '').trim();

    await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, recipeId);

      const race = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipeId}
          AND "scope" = 'OUTLET'
          AND "outletId" = ${currentOutletId}
          AND "status" IN ('DRAFT','SUBMITTED')
        LIMIT 1
        FOR UPDATE
      `);
      if (race[0]) {
        throw new ConflictException('An outlet Recipe draft was created concurrently. Refresh and continue that draft.');
      }

      const assignment = await tx.recipeCostingOutletAssignment.findUnique({
        where: {
          businessId_recipeId_outletId: {
            businessId: actor.businessId,
            recipeId,
            outletId: currentOutletId,
          },
        },
      });
      if (!assignment) {
        await tx.recipeCostingOutletAssignment.create({
          data: {
            id: randomUUID(),
            businessId: actor.businessId,
            recipeId,
            outletId: currentOutletId,
            isActive: true,
            origin: 'REUSED_FROM_OUTLET',
            profileMode: 'OUTLET_VARIANT',
            outletMenuItemId: destinationMenuItemId,
            sourceVersionId: sourceVersion.id,
            sourceOutletId: dto.sourceOutletId,
            activeOutletVersionId: null,
            assignedByUserId: actor.userId,
          },
        });
      } else if (!assignment.isActive) {
        await tx.recipeCostingOutletAssignment.update({
          where: { id: assignment.id },
          data: {
            isActive: true,
            origin: 'REUSED_FROM_OUTLET',
            sourceOutletId: dto.sourceOutletId,
            assignedByUserId: actor.userId,
            assignedAt: new Date(),
            unassignedAt: null,
            unassignedByUserId: null,
            unassignReason: null,
            recordVersion: { increment: 1 },
          },
        });
      }

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "RecipeCostingVersion"
          ("id","businessId","recipeId","versionNo","scope","outletId","outletVersionNo",
           "sourceVersionId","sourceOutletId","exchangeDraftId","destinationMenuItemId","outletProfileMode",
           "status","outputQuantity","outputUnitId","outputUnitLabel","portionCount","preparationLossPercent",
           "notes","recordVersion","createdByUserId","lastEditedByUserId","createdAt","updatedAt")
        VALUES
          (${versionId}, ${actor.businessId}, ${recipeId}, 0, 'OUTLET', ${currentOutletId}, NULL,
           ${sourceVersion.id}, ${dto.sourceOutletId}, ${exchangeDraftId}, ${destinationMenuItemId},
           ${effectiveProfileMode}::"RecipeCostingOutletProfileMode",
           'DRAFT', ${this.decimal(authoring.normalizedFormula.outputQuantity)},
           ${authoring.normalizedFormula.outputUnitId}, ${this.clean(authoring.normalizedFormula.outputUnitLabel)},
           ${this.decimal(authoring.normalizedFormula.portionCount)},
           ${this.decimal(authoring.normalizedFormula.preparationLossPercent)},
           ${this.importedText(authoring.normalizedFormula.notes)}, 1, ${actor.userId}, ${actor.userId},
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);

      let sortOrder = 0;
      for (const component of authoring.normalizedComponents) {
        const inventoryItemId = component.componentType === 'INVENTORY_ITEM'
          ? component.destinationInventoryItemId
          : null;
        const subRecipeId = component.componentType === 'SUB_RECIPE'
          ? component.destinationSubRecipeId
          : null;
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "RecipeCostingIngredient"
            ("id","businessId","recipeVersionId","componentType","inventoryItemId","subRecipeId","subRecipeVersionId",
             "sourceComponentId","sourceInventoryItemId","sourceSubRecipeId","sourceSubRecipeVersionId",
             "mappingConversionFactor","yieldPercent","mappingConfirmed",
             "quantity","unitId","unitLabel","wastePercent","sortOrder","note","createdAt","updatedAt")
          VALUES
            (${randomUUID()}, ${actor.businessId}, ${versionId},
             ${component.componentType}::"RecipeCostingComponentType",
             ${inventoryItemId}, ${subRecipeId}, NULL,
             ${component.sourceComponentId}, ${component.sourceInventoryItemId},
             ${component.sourceSubRecipeId}, ${component.sourceSubRecipeVersionId},
             ${this.decimal(component.conversionFactor ?? 1)}, ${this.decimal(component.yieldPercent ?? 100)},
             ${component.confirmed === true}, ${this.decimal(component.quantity)},
             ${component.unitId}, ${this.clean(component.unitLabel)}, ${this.decimal(component.wastePercent ?? 0)},
             ${sortOrder++}, ${this.importedText(component.note)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `);

        if (
          component.componentType === 'INVENTORY_ITEM' &&
          component.sourceInventoryItemId &&
          component.destinationInventoryItemId &&
          component.sourceInventoryItemId !== component.destinationInventoryItemId &&
          component.confirmed === true
        ) {
          await tx.$executeRaw(Prisma.sql`
            INSERT INTO "RecipeCostingIngredientBinding"
              ("id","businessId","outletId","sourceInventoryItemId","destinationInventoryItemId",
               "conversionFactor","yieldPercent","note","isActive","recordVersion","confirmedByUserId",
               "confirmedAt","createdAt","updatedAt")
            VALUES
              (${randomUUID()}, ${actor.businessId}, ${currentOutletId},
               ${component.sourceInventoryItemId}, ${component.destinationInventoryItemId},
               ${this.decimal(component.conversionFactor ?? 1)}, ${this.decimal(component.yieldPercent ?? 100)},
               ${this.importedText(component.note)}, true, 1, ${actor.userId}, CURRENT_TIMESTAMP,
               CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
            ON CONFLICT ("businessId","outletId","sourceInventoryItemId")
            DO UPDATE SET
              "destinationInventoryItemId" = EXCLUDED."destinationInventoryItemId",
              "conversionFactor" = EXCLUDED."conversionFactor",
              "yieldPercent" = EXCLUDED."yieldPercent",
              "note" = EXCLUDED."note",
              "isActive" = true,
              "recordVersion" = "RecipeCostingIngredientBinding"."recordVersion" + 1,
              "confirmedByUserId" = EXCLUDED."confirmedByUserId",
              "confirmedAt" = CURRENT_TIMESTAMP,
              "updatedAt" = CURRENT_TIMESTAMP
          `);
        }
      }

      const exchangeChanged = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingExchangeDraft"
        SET "status" = 'MATERIALIZED',
            "materializedVersionId" = ${versionId},
            "materializedAt" = CURRENT_TIMESTAMP,
            "updatedByUserId" = ${actor.userId},
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${exchangeDraftId}
          AND "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipeId}
          AND "targetOutletId" = ${currentOutletId}
          AND "status" = 'READY'
      `);
      if (exchangeChanged !== 1) {
        throw new ConflictException('Recipe Exchange setup changed before draft creation. Refresh and try again.');
      }

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId,
        versionId,
        action: 'OUTLET_IMPORT_DRAFT_CREATED',
        actorUserId: actor.userId,
        reason: this.clean(dto.reason),
        after: {
          scope: 'OUTLET',
          outletId: currentOutletId,
          versionNo: 0,
          sourceVersionId: sourceVersion.id,
          sourceVersionNo: sourceVersion.versionNo,
          sourceVersionScope: sourceVersion.scope,
          sourceOutletId: dto.sourceOutletId,
          destinationMenuItemId,
          profileMode: effectiveProfileMode,
          customized,
        },
        metadata: {
          exchangeDraftId,
          authority: 'LANE_B_RC_MO_2_R2B_OUTLET_DRAFT',
          permanentVersionAssigned: false,
          sourceImmutable: true,
          stockCopied: false,
          waccCopied: false,
          purchaseHistoryCopied: false,
          batchesCopied: false,
          reservationsCopied: false,
          consumptionCopied: false,
          wastageCopied: false,
        },
      });
    });

    return {
      ...(await this.detail(actor.businessId, recipe.id, { outletId: currentOutletId })),
      createdVersionId: versionId,
      created: true,
      continuedExistingDraft: false,
      sourceVersionId: sourceVersion.id,
      effectiveProfileMode,
      customized,
      authority: 'LANE_B_RC_MO_2_R2B_OUTLET_DRAFT',
      operationalMutationPerformed: false,
    };
  }

  async applyOutletExchange(
    actor: Actor,
    currentOutletId: string,
    recipeId: string,
    dto: ApplyRecipeCostingExchangeDto,
    allowedSourceOutletIds: string[],
  ) {
    void actor;
    void currentOutletId;
    void recipeId;
    void dto;
    void allowedSourceOutletIds;

    throw new ConflictException({
      code: 'RECIPE_EXCHANGE_DIRECT_APPLY_RETIRED',
      message:
        'Direct Recipe Exchange activation is retired. Save the exchange setup as a draft; operational use must proceed through the governed outlet Recipe draft, submit, approval and effective lifecycle.',
      authority: 'LANE_B_RC_MO_2_R2B_SAFETY_GATE',
      operationalMutationPerformed: false,
    });
  }

  async outletReuseCatalog(
    actor: Actor,
    currentOutletId: string,
    requestedSourceOutletId: string | null | undefined,
    allowedSourceOutletIds: string[],
  ) {
    const currentScope = await this.resolveCostScope(
      actor.businessId,
      'OUTLET',
      currentOutletId,
    );
    const allowed = [...new Set(
      allowedSourceOutletIds
        .map((value) => String(value ?? '').trim())
        .filter((value) => value && value !== currentOutletId),
    )];

    const sourceOutlets = allowed.length
      ? await this.prisma.outlet.findMany({
          where: {
            businessId: actor.businessId,
            status: 'ACTIVE',
            id: { in: allowed },
          },
          select: { id: true, name: true },
          orderBy: { name: 'asc' },
        })
      : [];
    const authorizedSourceIds = sourceOutlets.map((outlet) => outlet.id);
    const requested = String(requestedSourceOutletId ?? '').trim();
    if (requested && !authorizedSourceIds.includes(requested)) {
      throw new ForbiddenException(
        'The selected source outlet is outside your authorized work context.',
      );
    }
    const sourceOutletId = requested || authorizedSourceIds[0] || null;

    if (!sourceOutletId) {
      return {
        currentOutlet: {
          id: currentScope.outletId,
          name: currentScope.outletName,
        },
        sourceOutlets,
        sourceOutlet: null,
        recipes: [],
        authority: 'RECIPE_OUTLET_REUSE_WITH_LANE_A_MENU_AUTHORITY',
      };
    }

    const sourceOutlet =
      sourceOutlets.find((outlet) => outlet.id === sourceOutletId) ?? null;
    if (!sourceOutlet) {
      throw new ForbiddenException(
        'The selected source outlet is not authorized for this Recipe reuse workflow.',
      );
    }

    const rows = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        r."id" AS "recipeId",
        r."menuItemId",
        r."recipeCode",
        r."status" AS "recipeStatus",
        r."currentVersionNo",
        v."id" AS "currentVersionId",
        v."versionNo" AS "currentVersionNumber",
        v."effectiveFromAt",
        v."effectiveToAt",
        mi."name",
        mi."description",
        mi."imageUrl",
        c."name" AS "categoryName",
        pd."name" AS "departmentName",
        srcMoa."priceOverride" AS "sourceSellingPrice",
        srcMoa."isAvailable" AS "sourceIsAvailable",
        srcMoa."showInPOS" AS "sourceShowInPOS",
        tgtMoa."id" AS "targetMenuAssignmentId",
        tgtMoa."priceOverride" AS "targetSellingPrice",
        tgtMoa."isAvailable" AS "targetIsAvailable",
        tgtMoa."showInPOS" AS "targetShowInPOS"
      FROM "RecipeCostingOutletAssignment" srcRcoa
      JOIN "RecipeCostingRecipe" r
        ON r."businessId" = srcRcoa."businessId"
       AND r."id" = srcRcoa."recipeId"
       AND r."status" = 'ACTIVE'
       AND r."currentVersionNo" IS NOT NULL
      JOIN "MenuItem" mi
        ON mi."id" = r."menuItemId"
       AND mi."businessId" = r."businessId"
       AND mi."isDeleted" = false
      JOIN "MenuItemOutletAssignment" srcMoa
        ON srcMoa."businessId" = r."businessId"
       AND srcMoa."menuItemId" = r."menuItemId"
       AND srcMoa."outletId" = ${sourceOutletId}
       AND srcMoa."isAvailable" = true
      JOIN "RecipeCostingVersion" v
        ON v."businessId" = r."businessId"
       AND v."recipeId" = r."id"
       AND v."scope" = 'BUSINESS'
       AND v."versionNo" = r."currentVersionNo"
       AND v."status" = 'APPROVED'
       AND v."effectiveFromAt" IS NOT NULL
       AND (v."effectiveToAt" IS NULL OR v."effectiveToAt" > CURRENT_TIMESTAMP)
      LEFT JOIN "RecipeCostingOutletAssignment" tgtRcoa
        ON tgtRcoa."businessId" = r."businessId"
       AND tgtRcoa."recipeId" = r."id"
       AND tgtRcoa."outletId" = ${currentOutletId}
       AND tgtRcoa."isActive" = true
      LEFT JOIN "MenuItemOutletAssignment" tgtMoa
        ON tgtMoa."businessId" = r."businessId"
       AND tgtMoa."menuItemId" = r."menuItemId"
       AND tgtMoa."outletId" = ${currentOutletId}
      LEFT JOIN "MenuCategory" c ON c."id" = mi."categoryId"
      LEFT JOIN "ProductionDepartment" pd ON pd."id" = mi."departmentId"
      WHERE srcRcoa."businessId" = ${actor.businessId}
        AND srcRcoa."outletId" = ${sourceOutletId}
        AND srcRcoa."isActive" = true
        AND tgtRcoa."id" IS NULL
      ORDER BY mi."name" ASC
    `);

    const recipes = [] as any[];
    for (const row of rows) {
      const [
        missingCurrentDependencies,
        missingSourceDependencies,
        missingCurrentInventoryItems,
        missingSourceInventoryItems,
      ] = await Promise.all([
        this.missingSubRecipeOutletAssignments(
          actor.businessId,
          String(row.currentVersionId),
          currentOutletId,
        ),
        this.missingSubRecipeOutletAssignments(
          actor.businessId,
          String(row.currentVersionId),
          sourceOutletId,
        ),
        this.missingInventoryOutletAssignmentsForVersion(
          actor.businessId,
          String(row.currentVersionId),
          currentOutletId,
        ),
        this.missingInventoryOutletAssignmentsForVersion(
          actor.businessId,
          String(row.currentVersionId),
          sourceOutletId,
        ),
      ]);
      const targetMenuAssigned = Boolean(row.targetMenuAssignmentId);
      recipes.push({
        ...row,
        targetMenuAssigned,
        requiresMenuAdoption: !targetMenuAssigned,
        targetMenuConfigurationState: !targetMenuAssigned
          ? 'MISSING'
          : row.targetIsAvailable
            ? 'AVAILABLE'
            : 'UNAVAILABLE',
        missingCurrentOutletSubRecipes: missingCurrentDependencies,
        sourceDependencyIssues: missingSourceDependencies,
        missingCurrentOutletInventoryItems: missingCurrentInventoryItems,
        sourceInventoryIssues: missingSourceInventoryItems,
        canUseInCurrentOutlet:
          missingCurrentDependencies.length === 0 &&
          missingSourceDependencies.length === 0 &&
          missingCurrentInventoryItems.length === 0 &&
          missingSourceInventoryItems.length === 0,
        costingReadiness:
          missingCurrentDependencies.length > 0
            ? 'SUB_RECIPE_ASSIGNMENT_REQUIRED'
            : missingCurrentInventoryItems.length > 0
              ? 'INVENTORY_ITEM_ASSIGNMENT_REQUIRED'
              : missingSourceDependencies.length > 0 || missingSourceInventoryItems.length > 0
                ? 'SOURCE_OUTLET_AUTHORITY_INCOMPLETE'
                : 'RECALCULATE_FROM_CURRENT_OUTLET_AFTER_ASSIGNMENT',
      });
    }

    return {
      currentOutlet: {
        id: currentScope.outletId,
        name: currentScope.outletName,
      },
      sourceOutlets,
      sourceOutlet,
      recipes,
      authority: 'RECIPE_OUTLET_REUSE_WITH_LANE_A_MENU_AUTHORITY',
    };
  }

  async useRecipeInCurrentOutlet(
    actor: Actor,
    currentOutletId: string,
    recipeId: string,
    dto: unknown,
    allowedSourceOutletIds: string[],
  ) {
    void actor;
    void currentOutletId;
    void recipeId;
    void dto;
    void allowedSourceOutletIds;
    throw new ConflictException({
      code: 'RECIPE_OUTLET_DIRECT_REUSE_RETIRED',
      message:
        'Direct Recipe reuse is retired. Use Recipe Exchange to create an outlet draft, then submit and approve it through the governed local-version lifecycle.',
      authority: 'LANE_B_RC_MO_2_R2B_LOCAL_VERSION_LIFECYCLE',
      operationalMutationPerformed: false,
    });
  }

  private validateIngredientShape(
    ingredient: RecipeCostingIngredientDto,
    recipeId?: string,
  ) {
    if (ingredient.componentType === 'INVENTORY_ITEM') {
      if (!ingredient.inventoryItemId || ingredient.subRecipeId) {
        throw new BadRequestException(
          'Inventory ingredient requires inventoryItemId only',
        );
      }
    } else {
      if (!ingredient.subRecipeId || ingredient.inventoryItemId) {
        throw new BadRequestException(
          'Sub-recipe ingredient requires subRecipeId only',
        );
      }
      if (recipeId && ingredient.subRecipeId === recipeId) {
        throw new BadRequestException('A recipe cannot include itself');
      }
    }
    if (!ingredient.unitId && !this.clean(ingredient.unitLabel)) {
      throw new BadRequestException('Each ingredient requires a configured unit');
    }
  }

  private async validateIngredients(
    businessId: string,
    recipeId: string,
    ingredients: RecipeCostingIngredientDto[],
    outletId?: string | null,
  ) {
    for (const ingredient of ingredients) {
      this.validateIngredientShape(ingredient, recipeId);

      if (ingredient.componentType === 'INVENTORY_ITEM') {
        const item = await this.prisma.inventoryItem.findFirst({
          where: {
            id: ingredient.inventoryItemId!,
            businessId,
            isActive: true,
            isTrashed: false,
            ...(outletId
              ? {
                  outletSettings: {
                    some: {
                      businessId,
                      outletId,
                      isActive: true,
                    },
                  },
                }
              : {}),
          },
          select: { id: true, stockUnitId: true, name: true },
        });
        if (!item) {
          throw new BadRequestException(
            outletId
              ? 'Inventory ingredient is not assigned to the current outlet. Add it in Inventory first.'
              : 'Inventory ingredient not found',
          );
        }
        if (!item.stockUnitId) {
          throw new BadRequestException(`Inventory ingredient "${item.name}" needs a canonical stock UOM.`);
        }
        if (ingredient.unitId) {
          try {
            await this.conversionFactor(
              businessId,
              ingredient.unitId,
              item.stockUnitId,
              item.id,
            );
          } catch {
            throw new BadRequestException({
              code: 'RECIPE_UOM_CONVERSION_REQUIRED',
              message: `The selected Recipe UOM cannot be converted to the stock UOM for ${item.name}. Configure a governed conversion first.`,
              inventoryItemId: item.id,
              recipeUnitId: ingredient.unitId,
              stockUnitId: item.stockUnitId,
            });
          }
        }
      } else {
        if (outletId) {
          const operational = await this.operationalVersionForOutlet(
            businessId,
            ingredient.subRecipeId!,
            outletId,
          );
          if (!operational) {
            throw new BadRequestException({
              code: 'SUB_RECIPE_EFFECTIVE_OUTLET_VERSION_REQUIRED',
              message: 'Sub-recipe must have an effective approved version in the current outlet.',
              subRecipeId: ingredient.subRecipeId,
              outletId,
            });
          }
        } else {
          const sub = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            SELECT "id"
            FROM "RecipeCostingRecipe"
            WHERE "id" = ${ingredient.subRecipeId!}
              AND "businessId" = ${businessId}
              AND "status" <> 'ARCHIVED'
            LIMIT 1
          `);
          if (!sub[0]) throw new BadRequestException('Sub-recipe not found');
        }
      }

      if (ingredient.unitId) {
        const unit = await this.prisma.inventoryUnit.findFirst({
          where: { id: ingredient.unitId, businessId, isActive: true },
          select: { id: true },
        });
        if (!unit) throw new BadRequestException('Ingredient unit not found');
      }
      const mappingFactor = this.decimal(ingredient.mappingConversionFactor ?? 1);
      const yieldPercent = this.decimal(ingredient.yieldPercent ?? 100);
      if (mappingFactor.lte(0) || yieldPercent.lte(0) || yieldPercent.gt(100)) {
        throw new BadRequestException('Ingredient mapping conversion must be positive and yield must be between 0 and 100%.');
      }
    }
  }

  async createRecipe(
    actor: Actor,
    dto: CreateRecipeCostingRecipeDto,
    outletId: string,
  ) {
    const menuItem = await this.prisma.menuItem.findFirst({
      where: {
        id: dto.menuItemId,
        businessId: actor.businessId,
        isDeleted: false,
        outletAssignments: {
          some: { outletId, isAvailable: true },
        },
      },
      select: { id: true, name: true },
    });
    if (!menuItem) {
      throw new NotFoundException({
        code: 'RECIPE_MENU_ITEM_NOT_AVAILABLE_IN_CURRENT_OUTLET',
        message:
          'Choose a Menu item that is operationally available in the current outlet before creating a Recipe.',
      });
    }

    const existing = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id"
      FROM "RecipeCostingRecipe"
      WHERE "businessId" = ${actor.businessId} AND "menuItemId" = ${menuItem.id}
      LIMIT 1
    `);
    if (existing[0]) {
      throw new ConflictException('A costing recipe already exists for this menu item');
    }

    const ingredients = dto.ingredients ?? [];
    await this.validateIngredients(actor.businessId, '', ingredients, outletId);

    const recipeId = randomUUID();
    const versionId = randomUUID();

    await this.prisma.$transaction(async (tx) => {
      const code = await this.nextRecipeCode(tx, actor.businessId);
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "RecipeCostingRecipe"
          ("id","businessId","menuItemId","recipeCode","name","status",
           "recordVersion","createdByUserId","createdAt","updatedAt")
        VALUES
          (${recipeId}, ${actor.businessId}, ${menuItem.id}, ${code},
           ${this.clean(dto.name) ?? code}, 'DRAFT', 1, ${actor.userId},
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);

      await tx.recipeCostingOutletAssignment.create({
        data: {
          id: randomUUID(),
          businessId: actor.businessId,
          recipeId,
          outletId,
          isActive: true,
          origin: 'CREATED_IN_OUTLET',
          sourceOutletId: null,
          assignedByUserId: actor.userId,
        },
      });

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "RecipeCostingVersion"
          ("id","businessId","recipeId","versionNo","status","outputQuantity",
           "outputUnitId","outputUnitLabel","portionCount","preparationLossPercent",
           "notes","recordVersion","createdByUserId","lastEditedByUserId","createdAt","updatedAt")
        VALUES
          (${versionId}, ${actor.businessId}, ${recipeId}, 0, 'DRAFT',
           ${this.decimal(dto.outputQuantity ?? 1)}, ${dto.outputUnitId ?? null},
           ${this.clean(dto.outputUnitLabel)}, ${this.decimal(dto.portionCount ?? 1)},
           ${this.decimal(dto.preparationLossPercent ?? 0)}, ${this.clean(dto.notes)},
           1, ${actor.userId}, ${actor.userId}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);

      let index = 0;
      for (const ingredient of ingredients) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "RecipeCostingIngredient"
            ("id","businessId","recipeVersionId","componentType","inventoryItemId",
             "subRecipeId","subRecipeVersionId","quantity","unitId","unitLabel","wastePercent","sortOrder",
             "note","createdAt","updatedAt")
          VALUES
            (${randomUUID()}, ${actor.businessId}, ${versionId},
             ${ingredient.componentType}::"RecipeCostingComponentType",
             ${ingredient.inventoryItemId ?? null}, ${ingredient.subRecipeId ?? null}, NULL,
             ${this.decimal(ingredient.quantity)}, ${ingredient.unitId ?? null},
             ${this.clean(ingredient.unitLabel)},
             ${this.decimal(ingredient.wastePercent ?? 0)}, ${index++},
             ${this.clean(ingredient.note)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `);
      }

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId,
        versionId,
        action: 'WORKING_DRAFT_CREATED',
        actorUserId: actor.userId,
        after: {
          menuItemId: menuItem.id,
          workingDraftId: versionId,
          source: 'NEW_RECIPE',
          outletId,
          assignmentOrigin: 'CREATED_IN_OUTLET',
        },
        metadata: {
          authority: 'LANE_B_RECIPE_OUTLET_ASSIGNMENT',
          recipeOutletAssignedAtCreation: true,
        },
      });
    });

    return this.detail(actor.businessId, recipeId, { outletId });
  }

  async createVersion(
    actor: Actor,
    recipeId: string,
    dto: CreateRecipeCostingVersionDto,
    outletId: string,
  ) {
    const recipe = await this.ensureRecipeWritable(actor.businessId, recipeId);
    const assignment = await this.prisma.recipeCostingOutletAssignment.findUnique({
      where: {
        businessId_recipeId_outletId: {
          businessId: actor.businessId,
          recipeId,
          outletId,
        },
      },
    });
    if (!assignment?.isActive) {
      throw new NotFoundException('Recipe is not available in the current outlet.');
    }

    // Current work context is always the version authority for this route.
    // A Business Standard may be copied as the first local baseline, but it is
    // never edited and never participates in another outlet's blockers/history.
    const outletScopeFilter = Prisma.sql`"scope" = 'OUTLET' AND "outletId" = ${outletId}`;

    const openDraft = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT "id"
      FROM "RecipeCostingVersion"
      WHERE "businessId" = ${actor.businessId}
        AND "recipeId" = ${recipeId}
        AND ${outletScopeFilter}
        AND (
          "status" IN ('DRAFT','SUBMITTED')
          OR ("status" = 'APPROVED' AND "effectiveFromAt" IS NULL AND "scheduledEffectiveAt" IS NOT NULL)
        )
      LIMIT 1
    `);
    if (openDraft[0]) {
      throw new ConflictException(
        'Finish the current outlet working draft, submission, or scheduled outlet version first',
      );
    }

    const source = await this.operationalVersionForOutlet(
      actor.businessId,
      recipeId,
      outletId,
    );
    if (!source) {
      throw new NotFoundException(
        'No operational Recipe baseline is available in the current outlet.',
      );
    }

    await this.assertVersionSubRecipesAvailableInOutlet(
      actor.businessId,
      source.id,
      outletId,
    );
    const sourceIngredients = await this.ingredients(actor.businessId, source.id);
    const newId = randomUUID();
    const sourceIsCurrentOutlet =
      source.scope === 'OUTLET' && source.outletId === outletId;
    const draftSourceKind = sourceIsCurrentOutlet
      ? 'OUTLET_LOCAL_REVISION_DRAFT'
      : 'BUSINESS_STANDARD_TO_OUTLET_DRAFT';

    await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, recipeId);
      const blockers = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id"
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipeId}
          AND ${outletScopeFilter}
          AND (
            "status" IN ('DRAFT','SUBMITTED')
            OR ("status" = 'APPROVED' AND "effectiveFromAt" IS NULL AND "scheduledEffectiveAt" IS NOT NULL)
          )
        LIMIT 1
      `);
      if (blockers[0]) {
        throw new ConflictException(
          'Finish the current outlet working draft, submission, or scheduled outlet version first',
        );
      }

      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "RecipeCostingVersion"
          ("id","businessId","recipeId","versionNo","scope","outletId","outletVersionNo",
           "sourceVersionId","sourceOutletId","destinationMenuItemId","outletProfileMode",
           "status","outputQuantity","outputUnitId","outputUnitLabel","portionCount","preparationLossPercent",
           "notes","recordVersion","createdByUserId","lastEditedByUserId","createdAt","updatedAt")
        VALUES
          (${newId}, ${actor.businessId}, ${recipeId}, 0,
           'OUTLET'::"RecipeCostingVersionScope",
           ${outletId}, NULL,
           ${source.id}, ${sourceIsCurrentOutlet ? outletId : null},
           ${assignment.outletMenuItemId ?? recipe.menuItemId},
           'OUTLET_VARIANT'::"RecipeCostingOutletProfileMode",
           'DRAFT', ${source.outputQuantity}, ${source.outputUnitId}, ${source.outputUnitLabel},
           ${source.portionCount}, ${source.preparationLossPercent},
           ${this.clean(dto.notes) ?? source.notes}, 1, ${actor.userId}, ${actor.userId},
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      `);

      for (const ingredient of sourceIngredients) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "RecipeCostingIngredient"
            ("id","businessId","recipeVersionId","componentType","inventoryItemId",
             "subRecipeId","subRecipeVersionId","sourceComponentId","sourceInventoryItemId",
             "sourceSubRecipeId","sourceSubRecipeVersionId","mappingConversionFactor","yieldPercent","mappingConfirmed",
             "quantity","unitId","unitLabel","wastePercent","sortOrder","note","createdAt","updatedAt")
          VALUES
            (${randomUUID()}, ${actor.businessId}, ${newId},
             ${ingredient.componentType}::"RecipeCostingComponentType",
             ${ingredient.inventoryItemId}, ${ingredient.subRecipeId}, NULL,
             ${ingredient.id}, ${ingredient.sourceInventoryItemId ?? ingredient.inventoryItemId},
             ${ingredient.sourceSubRecipeId ?? ingredient.subRecipeId},
             ${ingredient.sourceSubRecipeVersionId ?? ingredient.subRecipeVersionId},
             ${ingredient.mappingConversionFactor ?? new Prisma.Decimal(1)},
             ${ingredient.yieldPercent ?? new Prisma.Decimal(100)},
             ${ingredient.mappingConfirmed ?? true},
             ${ingredient.quantity}, ${ingredient.unitId}, ${ingredient.unitLabel},
             ${ingredient.wastePercent}, ${ingredient.sortOrder}, ${this.importedText(ingredient.note)},
             CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `);
      }

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId,
        versionId: newId,
        action: 'WORKING_DRAFT_CREATED',
        actorUserId: actor.userId,
        metadata: {
          copiedFromApprovedVersionNo: source.versionNo > 0 ? source.versionNo : null,
          copiedFromOutletVersionNo: source.outletVersionNo,
          workingDraftId: newId,
          source: draftSourceKind,
          sourceScope: source.scope,
          sourceVersionId: source.id,
          sourceOutletId: sourceIsCurrentOutlet ? outletId : null,
          scope: 'OUTLET',
          outletId,
          isolationAuthority: 'CURRENT_OUTLET_ONLY',
        },
      });
    });

    return this.detail(actor.businessId, recipeId, { outletId });
  }

  async updateVersion(
    actor: Actor,
    versionId: string,
    dto: UpdateRecipeCostingVersionDto,
    outletId: string,
  ) {
    const current = await this.version(actor.businessId, versionId);
    await this.ensureRecipeWritable(actor.businessId, current.recipeId);
    if (current.scope === 'OUTLET' && current.outletId !== outletId) {
      throw new ForbiddenException('This outlet Recipe draft belongs to another outlet.');
    }
    if (current.status !== 'DRAFT') {
      throw new ConflictException('Only working drafts can be edited');
    }
    if (current.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Working draft changed. Refresh and try again.');
    }
    await this.validateIngredients(
      actor.businessId,
      current.recipeId,
      dto.ingredients,
      outletId,
    );

    const updated = await this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "outputQuantity" = ${this.decimal(dto.outputQuantity)},
            "outputUnitId" = ${dto.outputUnitId ?? null},
            "outputUnitLabel" = ${this.clean(dto.outputUnitLabel)},
            "portionCount" = ${this.decimal(dto.portionCount)},
            "preparationLossPercent" = ${this.decimal(dto.preparationLossPercent)},
            "notes" = ${this.importedText(dto.notes)},
            "outletProfileMode" = CASE WHEN "scope" = 'OUTLET' THEN 'OUTLET_VARIANT'::"RecipeCostingOutletProfileMode" ELSE "outletProfileMode" END,
            "lastEditedByUserId" = ${actor.userId},
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${versionId}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'DRAFT'
          AND "recordVersion" = ${dto.expectedVersion}
      `);
      if (changed !== 1) throw new ConflictException('Working draft changed');

      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "RecipeCostingIngredient"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeVersionId" = ${versionId}
      `);

      let index = 0;
      for (const ingredient of dto.ingredients) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "RecipeCostingIngredient"
            ("id","businessId","recipeVersionId","componentType","inventoryItemId",
             "subRecipeId","subRecipeVersionId","sourceComponentId","sourceInventoryItemId",
             "sourceSubRecipeId","sourceSubRecipeVersionId","mappingConversionFactor","yieldPercent","mappingConfirmed",
             "quantity","unitId","unitLabel","wastePercent","sortOrder","note","createdAt","updatedAt")
          VALUES
            (${randomUUID()}, ${actor.businessId}, ${versionId},
             ${ingredient.componentType}::"RecipeCostingComponentType",
             ${ingredient.inventoryItemId ?? null}, ${ingredient.subRecipeId ?? null}, NULL,
             ${this.clean(ingredient.sourceComponentId)},
             ${this.clean(ingredient.sourceInventoryItemId)},
             ${this.clean(ingredient.sourceSubRecipeId)},
             ${this.clean(ingredient.sourceSubRecipeVersionId)},
             ${this.decimal(ingredient.mappingConversionFactor ?? 1)},
             ${this.decimal(ingredient.yieldPercent ?? 100)},
             ${ingredient.mappingConfirmed !== false},
             ${this.decimal(ingredient.quantity)}, ${ingredient.unitId ?? null},
             ${this.clean(ingredient.unitLabel)},
             ${this.decimal(ingredient.wastePercent ?? 0)}, ${index++},
             ${this.importedText(ingredient.note)}, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `);
      }

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: current.recipeId,
        versionId,
        action: 'WORKING_DRAFT_UPDATED',
        actorUserId: actor.userId,
        before: { recordVersion: current.recordVersion },
        after: {
          recordVersion: current.recordVersion + 1,
          ingredientCount: dto.ingredients.length,
          scope: current.scope,
          outletId: current.outletId,
          outletProfileMode: current.scope === 'OUTLET' ? 'OUTLET_VARIANT' : null,
        },
      });

      return current.recordVersion + 1;
    });

    return {
      ...(await this.detail(actor.businessId, current.recipeId, { outletId })),
      updatedVersion: updated,
    };
  }

  private async resolveUnitId(
    businessId: string,
    unitId: string | null,
    unitLabel: string | null,
  ) {
    if (unitId) {
      const unit = await this.prisma.inventoryUnit.findFirst({
        where: { id: unitId, businessId, isActive: true },
        select: { id: true },
      });
      if (unit) return unit.id;
    }
    if (!unitLabel) return null;
    const units = await this.prisma.inventoryUnit.findMany({
      where: { businessId, isActive: true },
      select: { id: true, name: true, value: true },
    });
    const key = unitLabel.trim().toLowerCase();
    return units.find(
      (row) => row.value.toLowerCase() === key || row.name.toLowerCase() === key,
    )?.id ?? null;
  }

  private async conversionFactor(
    businessId: string,
    fromUnitId: string,
    toUnitId: string,
    itemId?: string | null,
  ) {
    if (fromUnitId === toUnitId) return new Prisma.Decimal(1);

    const [globalRows, itemRows] = await Promise.all([
      this.prisma.inventoryUnitConversion.findMany({
        where: { businessId, isActive: true },
        select: { fromUnitId: true, toUnitId: true, factor: true },
      }),
      itemId
        ? this.prisma.inventoryItemUnitConversion.findMany({
            where: { businessId, itemId, isActive: true },
            select: { fromUnitId: true, toUnitId: true, factor: true },
          })
        : Promise.resolve([]),
    ]);

    const edges = new Map<string, Prisma.Decimal>();
    const add = (
      from: string,
      to: string,
      factor: Prisma.Decimal | number | string,
    ) => {
      const f = this.decimal(factor);
      if (f.lte(0)) return;
      edges.set(`${from}:${to}`, f);
      edges.set(`${to}:${from}`, new Prisma.Decimal(1).div(f));
    };
    for (const row of globalRows) add(row.fromUnitId, row.toUnitId, row.factor);
    for (const row of itemRows) add(row.fromUnitId, row.toUnitId, row.factor);

    const adjacency = new Map<string, Array<{ to: string; factor: Prisma.Decimal }>>();
    for (const [key, factor] of edges) {
      const split = key.indexOf(':');
      const from = key.slice(0, split);
      const to = key.slice(split + 1);
      const list = adjacency.get(from) ?? [];
      list.push({ to, factor });
      adjacency.set(from, list);
    }

    const queue: Array<{ unit: string; factor: Prisma.Decimal; depth: number }> = [
      { unit: fromUnitId, factor: new Prisma.Decimal(1), depth: 0 },
    ];
    const visited = new Set<string>([fromUnitId]);

    while (queue.length) {
      const current = queue.shift()!;
      if (current.depth >= 8) continue;
      for (const edge of adjacency.get(current.unit) ?? []) {
        const factor = current.factor.mul(edge.factor);
        if (edge.to === toUnitId) return factor;
        if (!visited.has(edge.to)) {
          visited.add(edge.to);
          queue.push({ unit: edge.to, factor, depth: current.depth + 1 });
        }
      }
    }

    throw new BadRequestException(
      'A required unit conversion is not configured for this recipe',
    );
  }

  private async approvedVersionForRecipe(
    businessId: string,
    recipeId: string,
  ) {
    const rows = await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
      SELECT v.*
      FROM "RecipeCostingRecipe" r
      JOIN "RecipeCostingVersion" v
        ON v."businessId" = r."businessId"
       AND v."recipeId" = r."id"
       AND v."scope" = 'BUSINESS'
       AND v."versionNo" = r."currentVersionNo"
      WHERE r."businessId" = ${businessId}
        AND r."id" = ${recipeId}
        AND r."status" <> 'ARCHIVED'
        AND v."status" = 'APPROVED'
        AND v."effectiveFromAt" IS NOT NULL
        AND v."effectiveToAt" IS NULL
      LIMIT 1
    `);
    if (!rows[0]) {
      throw new BadRequestException('Sub-recipe must have a currently effective approved version');
    }
    return rows[0];
  }

  private async exactPinnedVersionForRecipe(
    businessId: string,
    recipeId: string,
    versionId: string,
  ) {
    const rows = await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
      SELECT *
      FROM "RecipeCostingVersion"
      WHERE "businessId" = ${businessId}
        AND "recipeId" = ${recipeId}
        AND "id" = ${versionId}
        AND "status" IN ('APPROVED','RETIRED')
      LIMIT 1
    `);
    if (!rows[0]) {
      throw new BadRequestException(
        'Pinned sub-recipe version is unavailable or no longer valid',
      );
    }
    return rows[0];
  }

  private async resolveSubmissionDependencyPins(
    businessId: string,
    versionId: string,
  ) {
    const parent = await this.version(businessId, versionId);
    const rows = await this.ingredients(businessId, versionId);
    const pins = new Map<string, string>();
    for (const row of rows) {
      if (row.componentType !== 'SUB_RECIPE') continue;
      if (!row.subRecipeId) {
        throw new BadRequestException('Invalid sub-recipe ingredient');
      }
      const nested =
        parent.scope === 'OUTLET' && parent.outletId
          ? await this.operationalVersionForOutlet(
              businessId,
              row.subRecipeId,
              parent.outletId,
            )
          : await this.approvedVersionForRecipe(businessId, row.subRecipeId);
      if (!nested) {
        throw new ConflictException({
          code: 'SUB_RECIPE_EFFECTIVE_OUTLET_VERSION_REQUIRED',
          message: 'Sub-recipe must have an effective approved version in the same outlet before submission.',
          subRecipeId: row.subRecipeId,
          outletId: parent.outletId,
        });
      }
      pins.set(row.id, nested.id);
    }
    return pins;
  }

  private async flattenVersion(
    businessId: string,
    version: VersionRow,
    visitedRecipes: Set<string>,
    submissionPins?: Map<string, string>,
  ): Promise<Map<string, Prisma.Decimal>> {
    if (visitedRecipes.has(version.recipeId)) {
      throw new BadRequestException('Recipe/sub-recipe cycle detected');
    }
    const nextVisited = new Set(visitedRecipes);
    nextVisited.add(version.recipeId);

    const rows = await this.ingredients(businessId, version.id);
    if (!rows.length) {
      throw new BadRequestException('Recipe version has no ingredients');
    }

    const result = new Map<string, Prisma.Decimal>();

    for (const row of rows) {
      const wasteFactor = new Prisma.Decimal(1).plus(
        this.decimal(row.wastePercent).div(100),
      );
      const requested = this.decimal(row.quantity).mul(wasteFactor);

      if (row.componentType === 'INVENTORY_ITEM') {
        if (!row.inventoryItemId) {
          throw new BadRequestException('Invalid inventory ingredient');
        }
        const item = await this.prisma.inventoryItem.findFirst({
          where: {
            id: row.inventoryItemId,
            businessId,
            isActive: true,
            isTrashed: false,
          },
          select: {
            id: true,
            name: true,
            stockUnitId: true,
            stockUnit: { select: { id: true, value: true } },
          },
        });
        if (!item?.stockUnitId || !item.stockUnit) {
          throw new BadRequestException(
            `Recipe ingredient "${item?.name ?? row.inventoryItemId}" needs a canonical stock unit`,
          );
        }

        const fromUnitId = await this.resolveUnitId(
          businessId,
          row.unitId,
          row.unitLabel,
        );
        if (!fromUnitId) {
          throw new BadRequestException(
            `Recipe ingredient "${item.name}" has an unknown unit`,
          );
        }
        const factor = await this.conversionFactor(
          businessId,
          fromUnitId,
          item.stockUnitId,
          item.id,
        );
        const mappingFactor = this.decimal(row.mappingConversionFactor ?? 1);
        const yieldPercent = this.decimal(row.yieldPercent ?? 100);
        if (mappingFactor.lte(0) || yieldPercent.lte(0) || yieldPercent.gt(100)) {
          throw new BadRequestException(`Recipe ingredient "${item.name}" has invalid outlet mapping conversion/yield authority`);
        }
        const stockQty = requested
          .mul(factor)
          .mul(mappingFactor)
          .div(yieldPercent.div(100));
        result.set(
          item.id,
          (result.get(item.id) ?? new Prisma.Decimal(0)).plus(stockQty),
        );
        continue;
      }

      if (!row.subRecipeId) throw new BadRequestException('Invalid sub-recipe ingredient');
      const dependencyVersionId =
        row.subRecipeVersionId ?? submissionPins?.get(row.id) ?? null;
      if (version.status !== 'DRAFT' && !dependencyVersionId) {
        throw new BadRequestException(
          'Recipe dependency authority is incomplete. Return the version to draft and submit it again.',
        );
      }
      const nested = dependencyVersionId
        ? await this.exactPinnedVersionForRecipe(
            businessId,
            row.subRecipeId,
            dependencyVersionId,
          )
        : version.scope === 'OUTLET' && version.outletId
          ? await this.operationalVersionForOutlet(
              businessId,
              row.subRecipeId,
              version.outletId,
            )
          : await this.approvedVersionForRecipe(businessId, row.subRecipeId);
      if (!nested) {
        throw new ConflictException('Sub-recipe does not have an effective approved version in this outlet');
      }
      if (
        version.scope === 'OUTLET' &&
        version.outletId &&
        nested.scope === 'OUTLET' &&
        nested.outletId !== version.outletId
      ) {
        throw new ConflictException('Cross-outlet sub-recipe dependency is not allowed');
      }
      const nestedOutput = this.decimal(nested.outputQuantity);
      if (nestedOutput.lte(0)) throw new BadRequestException('Sub-recipe output must be greater than zero');

      let requestedOutput = requested;
      const fromUnitId = await this.resolveUnitId(businessId, row.unitId, row.unitLabel);
      if (fromUnitId && nested.outputUnitId) {
        const factor = await this.conversionFactor(
          businessId,
          fromUnitId,
          nested.outputUnitId,
          null,
        );
        requestedOutput = requested.mul(factor);
      } else if (fromUnitId || nested.outputUnitId) {
        throw new BadRequestException(
          'Sub-recipe ingredient unit must match a configured sub-recipe output unit',
        );
      } else {
        const fromLabel = (row.unitLabel ?? '').trim().toLowerCase();
        const outputLabel = (nested.outputUnitLabel ?? '').trim().toLowerCase();
        if (fromLabel && outputLabel && fromLabel !== outputLabel) {
          throw new BadRequestException('Sub-recipe output unit labels do not match');
        }
      }

      const nestedFlat = await this.flattenVersion(
        businessId,
        nested,
        nextVisited,
      );
      const multiplier = requestedOutput.div(nestedOutput);
      for (const [itemId, qty] of nestedFlat) {
        result.set(
          itemId,
          (result.get(itemId) ?? new Prisma.Decimal(0)).plus(qty.mul(multiplier)),
        );
      }
    }

    const loss = this.decimal(version.preparationLossPercent);
    if (loss.lt(0) || loss.gte(100)) {
      throw new BadRequestException('Preparation loss must be between 0 and 100');
    }
    if (loss.gt(0)) {
      const factor = new Prisma.Decimal(1).div(
        new Prisma.Decimal(1).minus(loss.div(100)),
      );
      for (const [itemId, qty] of result) {
        result.set(itemId, qty.mul(factor));
      }
    }

    return result;
  }

  private async resolveCostScope(
    businessId: string,
    requestedScope?: RecipeCostScope | null,
    requestedOutletId?: string | null,
  ): Promise<CostScopeView> {
    const scope: RecipeCostScope =
      requestedScope === 'OUTLET' || requestedOutletId ? 'OUTLET' : 'BUSINESS';

    if (scope === 'BUSINESS') {
      return {
        scope,
        outletId: null,
        outletName: null,
        label: 'Business aggregate',
      };
    }

    const outletId = this.clean(requestedOutletId);
    if (!outletId) {
      throw new BadRequestException('Outlet scope requires an outlet');
    }

    const outlet = await this.prisma.outlet.findFirst({
      where: {
        id: outletId,
        businessId,
        status: 'ACTIVE',
      },
      select: {
        id: true,
        name: true,
      },
    });
    if (!outlet) {
      throw new BadRequestException('Selected costing outlet is unavailable');
    }

    return {
      scope,
      outletId: outlet.id,
      outletName: outlet.name,
      label: `Outlet · ${outlet.name}`,
    };
  }

  async manualCostOverrides(businessId: string, outletId?: string) {
    const requestedOutletId = this.clean(outletId);
    if (requestedOutletId) {
      await this.resolveCostScope(businessId, 'OUTLET', requestedOutletId);
    }

    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        o.*,
        i."name" AS "inventoryItemName",
        u."value" AS "stockUnitValue",
        outlet."name" AS "outletName"
      FROM "RecipeCostingManualCostOverride" o
      JOIN "InventoryItem" i
        ON i."id" = o."inventoryItemId"
       AND i."businessId" = o."businessId"
      LEFT JOIN "InventoryUnit" u
        ON u."id" = i."stockUnitId"
      LEFT JOIN "Outlet" outlet
        ON outlet."id" = o."outletId"
       AND outlet."businessId" = o."businessId"
      WHERE o."businessId" = ${businessId}
        AND o."isActive" = true
        AND (
          (${requestedOutletId}::text IS NULL AND o."outletId" IS NULL)
          OR (
            ${requestedOutletId}::text IS NOT NULL
            AND o."outletId" = ${requestedOutletId}
          )
        )
      ORDER BY
        CASE WHEN o."outletId" IS NULL THEN 1 ELSE 0 END,
        i."name" ASC,
        o."updatedAt" DESC
      LIMIT 500
    `);
  }

  async upsertManualCostOverride(
    actor: Actor,
    dto: UpsertRecipeManualCostOverrideDto,
    authorizedOutletId: string | null = null,
  ) {
    const reason = this.clean(dto.reason);
    if (!reason) {
      throw new BadRequestException('A controlled fallback reason is required');
    }

    const item = await this.prisma.inventoryItem.findFirst({
      where: {
        id: dto.inventoryItemId,
        businessId: actor.businessId,
        isActive: true,
        isTrashed: false,
      },
      select: {
        id: true,
        name: true,
        stockUnitId: true,
        stockUnit: { select: { value: true } },
      },
    });
    if (!item?.stockUnitId || !item.stockUnit) {
      throw new BadRequestException(
        'The inventory item requires a canonical stock unit before a manual fallback can be configured',
      );
    }
    const stockUnitId = item.stockUnitId;
    const stockUnitValue = item.stockUnit.value;

    const outletId = this.clean(dto.outletId);
    if (outletId && outletId !== this.clean(authorizedOutletId)) {
      throw new ForbiddenException(
        'Manual outlet fallback must match the backend-authorized current outlet',
      );
    }
    const scope = await this.resolveCostScope(
      actor.businessId,
      outletId ? 'OUTLET' : 'BUSINESS',
      outletId,
    );
    const unitCost = this.decimal(dto.unitCost);
    if (unitCost.lte(0)) {
      throw new BadRequestException('Manual fallback cost must be greater than zero');
    }

    const saved = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
        WITH advisory_lock AS (
          SELECT pg_advisory_xact_lock(
            CAST(
              hashtext(
                ${`softzeno:recipe-costing:manual-cost:${actor.businessId}:${item.id}:${outletId ?? 'BUSINESS'}`}
              ) AS bigint
            )
          )
        )
        SELECT 1::int AS "acquired" FROM advisory_lock
      `);

      const existingRows = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingManualCostOverride"
        WHERE "businessId" = ${actor.businessId}
          AND "inventoryItemId" = ${item.id}
          AND "isActive" = true
          AND (
            (${outletId}::text IS NULL AND "outletId" IS NULL)
            OR "outletId" = ${outletId}
          )
        ORDER BY "updatedAt" DESC
        LIMIT 1
        FOR UPDATE
      `);
      const existing = existingRows[0] ?? null;

      if (existing) {
        if (Number(existing.recordVersion) !== dto.expectedVersion) {
          throw new ConflictException(
            'Manual costing fallback changed. Refresh and try again.',
          );
        }
        const rows = await tx.$queryRaw<any[]>(Prisma.sql`
          UPDATE "RecipeCostingManualCostOverride"
          SET "unitCost" = ${unitCost},
              "reason" = ${reason},
              "recordVersion" = "recordVersion" + 1,
              "effectiveFrom" = CURRENT_TIMESTAMP,
              "updatedByUserId" = ${actor.userId},
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${String(existing.id)}
            AND "businessId" = ${actor.businessId}
            AND "recordVersion" = ${dto.expectedVersion}
            AND "isActive" = true
          RETURNING *
        `);
        if (!rows[0]) {
          throw new ConflictException(
            'Manual costing fallback changed. Refresh and try again.',
          );
        }

        await this.auditEvent(tx, {
          businessId: actor.businessId,
          action: 'MANUAL_COST_FALLBACK_UPDATED',
          actorUserId: actor.userId,
          reason,
          before: {
            inventoryItemId: item.id,
            inventoryItemName: item.name,
            outletId: existing.outletId ?? null,
            unitCost: String(existing.unitCost),
            recordVersion: Number(existing.recordVersion),
          },
          after: {
            inventoryItemId: item.id,
            inventoryItemName: item.name,
            outletId: outletId ?? null,
            unitCost: unitCost.toString(),
            recordVersion: Number(rows[0].recordVersion),
          },
          metadata: {
            scope: scope.scope,
            scopeLabel: scope.label,
            stockUnitId,
            stockUnitValue,
          },
        });
        return rows[0];
      }

      if (dto.expectedVersion !== 0) {
        throw new ConflictException(
          'Manual costing fallback no longer exists. Refresh and try again.',
        );
      }

      const rows = await tx.$queryRaw<any[]>(Prisma.sql`
        INSERT INTO "RecipeCostingManualCostOverride"
          ("id","businessId","inventoryItemId","outletId","unitCost","reason",
           "isActive","recordVersion","effectiveFrom","updatedByUserId","createdAt","updatedAt")
        VALUES
          (${randomUUID()}, ${actor.businessId}, ${item.id}, ${outletId},
           ${unitCost}, ${reason}, true, 1, CURRENT_TIMESTAMP, ${actor.userId},
           CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        RETURNING *
      `);
      const created = rows[0];
      await this.auditEvent(tx, {
        businessId: actor.businessId,
        action: 'MANUAL_COST_FALLBACK_CREATED',
        actorUserId: actor.userId,
        reason,
        after: {
          inventoryItemId: item.id,
          inventoryItemName: item.name,
          outletId: outletId ?? null,
          unitCost: unitCost.toString(),
          recordVersion: 1,
        },
        metadata: {
          scope: scope.scope,
          scopeLabel: scope.label,
          stockUnitId,
          stockUnitValue,
        },
      });
      return created;
    });

    const overrides = await this.manualCostOverrides(
      actor.businessId,
      outletId ?? undefined,
    );
    return (
      overrides.find((row) => String(row.id) === String(saved.id)) ?? saved
    );
  }

  async deactivateManualCostOverride(
    actor: Actor,
    overrideId: string,
    dto: DeactivateRecipeManualCostOverrideDto,
    authorizedOutletId: string | null = null,
    allowBusinessManualCostAuthority = false,
  ) {
    const reason = this.clean(dto.reason);
    if (!reason) {
      throw new BadRequestException('A deactivation reason is required');
    }

    return this.prisma.$transaction(async (tx) => {
      const existingRows = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingManualCostOverride"
        WHERE "id" = ${overrideId}
          AND "businessId" = ${actor.businessId}
          AND "isActive" = true
        LIMIT 1
        FOR UPDATE
      `);
      const existing = existingRows[0];
      if (!existing) {
        throw new NotFoundException('Manual costing fallback not found');
      }
      if (Number(existing.recordVersion) !== dto.expectedVersion) {
        throw new ConflictException(
          'Manual costing fallback changed. Refresh and try again.',
        );
      }
      if (!existing.outletId && !allowBusinessManualCostAuthority) {
        throw new ForbiddenException(
          'Business-wide manual cost deactivation requires Cost Analysis permission',
        );
      }
      if (existing.outletId && String(existing.outletId) !== this.clean(authorizedOutletId)) {
        throw new ForbiddenException(
          'Manual outlet fallback belongs to a different outlet work context',
        );
      }

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingManualCostOverride"
        SET "isActive" = false,
            "recordVersion" = "recordVersion" + 1,
            "updatedByUserId" = ${actor.userId},
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${overrideId}
          AND "businessId" = ${actor.businessId}
          AND "recordVersion" = ${dto.expectedVersion}
          AND "isActive" = true
      `);
      if (changed !== 1) {
        throw new ConflictException(
          'Manual costing fallback changed. Refresh and try again.',
        );
      }

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        action: 'MANUAL_COST_FALLBACK_DEACTIVATED',
        actorUserId: actor.userId,
        reason,
        before: {
          id: existing.id,
          inventoryItemId: existing.inventoryItemId,
          outletId: existing.outletId ?? null,
          unitCost: String(existing.unitCost),
          recordVersion: Number(existing.recordVersion),
        },
        metadata: {
          costingAuthority: 'MANUAL_CONTROLLED_FALLBACK',
        },
      });
      return { deactivated: true, id: overrideId };
    });
  }

  private async replacementUnitCost(
    businessId: string,
    itemId: string,
    scope: CostScopeView,
  ): Promise<ResolvedUnitCost> {
    const item = await this.prisma.inventoryItem.findFirst({
      where: {
        id: itemId,
        businessId,
        isActive: true,
        isTrashed: false,
      },
      select: {
        id: true,
        name: true,
        costPrice: true,
        stockUnitId: true,
        updatedAt: true,
        stockUnit: { select: { value: true } },
      },
    });
    if (!item?.stockUnitId || !item.stockUnit) {
      throw new BadRequestException(
        'Inventory item is missing its canonical stock unit',
      );
    }

    const attempts: CostSourceAttempt[] = [];
    const availableResult = (
      source: RecipeCostSource,
      cost: Prisma.Decimal,
      basisAt: Date | null,
      referenceId: string | null,
      referenceLabel: string | null,
      reason: string,
    ): ResolvedUnitCost => {
      attempts.push({
        source,
        available: true,
        reason,
        unitCost: cost.toFixed(6),
        basisAt: this.timestampValue(basisAt),
        referenceId,
        referenceLabel,
      });
      return {
        cost,
        source,
        itemName: item.name,
        stockUnitId: item.stockUnitId!,
        stockUnitValue: item.stockUnit!.value,
        basisAt,
        referenceId,
        referenceLabel,
        fallbackDepth: attempts.length - 1,
        attempts,
        diagnostic: null,
      };
    };
    const unavailable = (source: RecipeCostSource, reason: string) => {
      attempts.push({
        source,
        available: false,
        reason,
        unitCost: null,
        basisAt: null,
        referenceId: null,
        referenceLabel: null,
      });
    };

    if (scope.scope === 'OUTLET') {
      const outletSetting =
        await this.prisma.inventoryItemOutletSetting.findUnique({
          where: {
            businessId_outletId_itemId: {
              businessId,
              outletId: scope.outletId!,
              itemId,
            },
          },
          select: { id: true, isActive: true },
        });
      if (!outletSetting?.isActive) {
        const reason =
          `Inventory item is not assigned to ${scope.label}; Lane-C outlet authority blocks operational costing.`;
        unavailable('WEIGHTED_INVENTORY_COST', reason);
        unavailable('LATEST_APPROVED_PURCHASE', reason);
        unavailable('STANDARD_COST', reason);
        unavailable('MANUAL_CONTROLLED_FALLBACK', reason);
        return {
          cost: null,
          source: null,
          itemName: item.name,
          stockUnitId: item.stockUnitId,
          stockUnitValue: item.stockUnit.value,
          basisAt: null,
          referenceId: null,
          referenceLabel: null,
          fallbackDepth: null,
          attempts,
          diagnostic: reason,
        };
      }
    }

    const balances = await this.prisma.inventoryStockBalance.findMany({
      where: {
        businessId,
        itemId,
        location: scope.scope === 'OUTLET'
          ? {
              businessId,
              outletId: scope.outletId!,
              scope: 'OUTLET',
              isActive: true,
              isTrashed: false,
            }
          : {
              businessId,
              isActive: true,
              isTrashed: false,
            },
      },
      select: {
        locationId: true,
        quantityOnHand: true,
        averageUnitCost: true,
        lastMovementAt: true,
        updatedAt: true,
        location: {
          select: {
            name: true,
            outletId: true,
          },
        },
      },
    });
    let balanceQuantity = new Prisma.Decimal(0);
    let balanceValue = new Prisma.Decimal(0);
    let balanceBasisAt: Date | null = null;
    let valuedLocations = 0;
    for (const row of balances) {
      const quantity = this.decimal(row.quantityOnHand);
      const average = this.decimal(row.averageUnitCost);
      if (quantity.lte(0) || average.lte(0)) continue;
      balanceQuantity = balanceQuantity.plus(quantity);
      balanceValue = balanceValue.plus(quantity.mul(average));
      valuedLocations += 1;
      const candidateAt = row.lastMovementAt ?? row.updatedAt;
      if (
        candidateAt &&
        (!balanceBasisAt || candidateAt.getTime() > balanceBasisAt.getTime())
      ) {
        balanceBasisAt = candidateAt;
      }
    }
    if (balanceQuantity.gt(0) && balanceValue.gt(0)) {
      return availableResult(
        'WEIGHTED_INVENTORY_COST',
        balanceValue.div(balanceQuantity),
        balanceBasisAt,
        null,
        `${valuedLocations} valued stock location${valuedLocations === 1 ? '' : 's'}`,
        `Positive on-hand stock valued using ${scope.label}`,
      );
    }
    unavailable(
      'WEIGHTED_INVENTORY_COST',
      `No positive on-hand inventory with a valued average unit cost in ${scope.label}`,
    );

    const outletCondition =
      scope.scope === 'OUTLET'
        ? Prisma.sql`
            AND gr."outletId" = ${scope.outletId}
            AND loc."outletId" = ${scope.outletId}
            AND loc."scope" = 'OUTLET'
          `
        : Prisma.sql``;
    const purchaseRows = await this.prisma.$queryRaw<Array<{
      goodsReceiptLineId: string;
      goodsReceiptId: string;
      receiptNumber: string;
      stockUnitCost: Prisma.Decimal;
      basisAt: Date;
      sourceOutletId: string | null;
    }>>(Prisma.sql`
      SELECT
        gl."id" AS "goodsReceiptLineId",
        gr."id" AS "goodsReceiptId",
        gr."receiptNumber" AS "receiptNumber",
        gl."stockUnitCostSnapshot" AS "stockUnitCost",
        COALESCE(gr."postedAt", gr."approvedAt", gr."receiptDate", gr."createdAt") AS "basisAt",
        gr."outletId" AS "sourceOutletId"
      FROM "ProcurementGoodsReceiptLine" gl
      JOIN "ProcurementGoodsReceipt" gr
        ON gr."id" = gl."goodsReceiptId"
       AND gr."businessId" = ${businessId}
      LEFT JOIN "InventoryLocation" loc
        ON loc."id" = gl."destinationLocationId"
       AND loc."businessId" = gr."businessId"
      WHERE gl."inventoryItemId" = ${itemId}
        AND gr."status" = 'POSTED'
        AND gl."componentType" = 'PURCHASED'
        AND gl."stockUnitCostSnapshot" IS NOT NULL
        AND gl."stockUnitCostSnapshot" > 0
        ${outletCondition}
      ORDER BY
        COALESCE(gr."postedAt", gr."approvedAt", gr."receiptDate", gr."createdAt") DESC,
        gl."createdAt" DESC,
        gl."id" DESC
      LIMIT 1
    `);
    const purchase = purchaseRows[0];
    if (purchase) {
      return availableResult(
        'LATEST_APPROVED_PURCHASE',
        this.decimal(purchase.stockUnitCost),
        purchase.basisAt,
        purchase.goodsReceiptId,
        purchase.receiptNumber,
        `Latest posted purchased receipt in ${scope.label}`,
      );
    }
    unavailable(
      'LATEST_APPROVED_PURCHASE',
      `No posted purchased receipt with stock-unit cost evidence in ${scope.label}`,
    );

    const standardCost = this.decimal(item.costPrice);
    if (scope.scope === 'BUSINESS' && standardCost.gt(0)) {
      return availableResult(
        'STANDARD_COST',
        standardCost,
        item.updatedAt,
        item.id,
        'Inventory item master cost',
        'Business master standard cost is configured for analytical costing',
      );
    }
    unavailable(
      'STANDARD_COST',
      scope.scope === 'OUTLET'
        ? 'Business master standard cost is analytical only and is never inherited by an outlet operational cost'
        : 'Inventory item standard/master cost is not configured',
    );

    const manualRows = await this.prisma.$queryRaw<Array<{
      id: string;
      outletId: string | null;
      unitCost: Prisma.Decimal;
      reason: string;
      effectiveFrom: Date;
      updatedAt: Date;
    }>>(Prisma.sql`
      SELECT
        "id","outletId","unitCost","reason","effectiveFrom","updatedAt"
      FROM "RecipeCostingManualCostOverride"
      WHERE "businessId" = ${businessId}
        AND "inventoryItemId" = ${itemId}
        AND "isActive" = true
        AND "effectiveFrom" <= CURRENT_TIMESTAMP
        AND (
          ${
            scope.scope === 'OUTLET'
              ? Prisma.sql`"outletId" = ${scope.outletId}`
              : Prisma.sql`"outletId" IS NULL`
          }
        )
      ORDER BY
        "updatedAt" DESC
      LIMIT 1
    `);
    const manual = manualRows[0];
    if (manual && this.decimal(manual.unitCost).gt(0)) {
      return availableResult(
        'MANUAL_CONTROLLED_FALLBACK',
        this.decimal(manual.unitCost),
        manual.updatedAt ?? manual.effectiveFrom,
        manual.id,
        scope.scope === 'OUTLET' ? 'Outlet controlled fallback' : 'Business controlled fallback',
        manual.reason,
      );
    }
    unavailable(
      'MANUAL_CONTROLLED_FALLBACK',
      `No active controlled manual fallback is configured for ${scope.label}`,
    );

    return {
      cost: null,
      source: null,
      itemName: item.name,
      stockUnitId: item.stockUnitId,
      stockUnitValue: item.stockUnit.value,
      basisAt: null,
      referenceId: null,
      referenceLabel: null,
      fallbackDepth: null,
      attempts,
      diagnostic: `No governed cost source is available for ${item.name} in ${scope.label}`,
    };
  }

  private async mapFlatIngredientsForOutlet(
    businessId: string,
    outletId: string,
    sourceFlat: Map<string, Prisma.Decimal>,
  ) {
    const sourceItemIds = [...sourceFlat.keys()];
    if (!sourceItemIds.length) {
      return {
        flat: sourceFlat,
        authority: [] as Array<Record<string, unknown>>,
        diagnostics: [] as Array<{
          code: string;
          inventoryItemId?: string;
          inventoryItemName?: string;
          message: string;
        }>,
      };
    }

    const [sourceItems, assignedRows, bindingRows] = await Promise.all([
      this.prisma.inventoryItem.findMany({
        where: { businessId, id: { in: sourceItemIds } },
        select: { id: true, name: true, stockUnitId: true },
      }),
      this.prisma.inventoryItemOutletSetting.findMany({
        where: { businessId, outletId, itemId: { in: sourceItemIds }, isActive: true },
        select: { itemId: true },
      }),
      this.prisma.$queryRaw<Array<{
        sourceInventoryItemId: string;
        destinationInventoryItemId: string;
        conversionFactor: Prisma.Decimal;
        yieldPercent: Prisma.Decimal;
        recordVersion: number;
        confirmedAt: Date;
        destinationName: string;
        destinationStockUnitId: string | null;
      }>>(Prisma.sql`
        SELECT
          b."sourceInventoryItemId",
          b."destinationInventoryItemId",
          b."conversionFactor",
          b."yieldPercent",
          b."recordVersion",
          b."confirmedAt",
          di."name" AS "destinationName",
          di."stockUnitId" AS "destinationStockUnitId"
        FROM "RecipeCostingIngredientBinding" b
        JOIN "InventoryItem" di
          ON di."id" = b."destinationInventoryItemId"
         AND di."businessId" = b."businessId"
         AND di."isActive" = true
         AND di."isTrashed" = false
        JOIN "InventoryItemOutletSetting" ios
          ON ios."businessId" = b."businessId"
         AND ios."outletId" = b."outletId"
         AND ios."itemId" = b."destinationInventoryItemId"
         AND ios."isActive" = true
        WHERE b."businessId" = ${businessId}
          AND b."outletId" = ${outletId}
          AND b."isActive" = true
          AND b."sourceInventoryItemId" IN (${Prisma.join(sourceItemIds)})
      `),
    ]);

    const sourceNameById = new Map(sourceItems.map((row) => [row.id, row.name]));
    const assigned = new Set(assignedRows.map((row) => row.itemId));
    const bindingBySource = new Map(
      bindingRows.map((row) => [row.sourceInventoryItemId, row] as const),
    );
    const mapped = new Map<string, Prisma.Decimal>();
    const authority: Array<Record<string, unknown>> = [];
    const diagnostics: Array<{
      code: string;
      inventoryItemId?: string;
      inventoryItemName?: string;
      message: string;
    }> = [];

    for (const [sourceItemId, sourceQty] of sourceFlat) {
      if (assigned.has(sourceItemId)) {
        mapped.set(
          sourceItemId,
          (mapped.get(sourceItemId) ?? new Prisma.Decimal(0)).plus(sourceQty),
        );
        authority.push({
          sourceInventoryItemId: sourceItemId,
          destinationInventoryItemId: sourceItemId,
          resolution: 'SAME_BUSINESS_ITEM_ID',
          conversionFactor: '1',
          yieldPercent: '100',
        });
        continue;
      }

      const binding = bindingBySource.get(sourceItemId);
      if (!binding) {
        diagnostics.push({
          code: 'INGREDIENT_MAPPING_REQUIRED',
          inventoryItemId: sourceItemId,
          inventoryItemName: sourceNameById.get(sourceItemId) ?? sourceItemId,
          message: `Map ${sourceNameById.get(sourceItemId) ?? sourceItemId} to an Inventory item used by this outlet.`,
        });
        continue;
      }

      const factor = this.decimal(binding.conversionFactor);
      const yieldPercent = this.decimal(binding.yieldPercent);
      if (factor.lte(0) || yieldPercent.lte(0) || yieldPercent.gt(100)) {
        diagnostics.push({
          code: 'INGREDIENT_MAPPING_INVALID',
          inventoryItemId: sourceItemId,
          inventoryItemName: sourceNameById.get(sourceItemId) ?? sourceItemId,
          message: 'The outlet ingredient binding has an invalid conversion factor or yield.',
        });
        continue;
      }
      const destinationQty = sourceQty
        .mul(factor)
        .div(yieldPercent.div(100));
      mapped.set(
        binding.destinationInventoryItemId,
        (mapped.get(binding.destinationInventoryItemId) ?? new Prisma.Decimal(0)).plus(destinationQty),
      );
      authority.push({
        sourceInventoryItemId: sourceItemId,
        sourceInventoryItemName: sourceNameById.get(sourceItemId) ?? sourceItemId,
        destinationInventoryItemId: binding.destinationInventoryItemId,
        destinationInventoryItemName: binding.destinationName,
        resolution: 'CONFIRMED_OUTLET_BINDING',
        conversionFactor: factor.toFixed(8),
        yieldPercent: yieldPercent.toFixed(4),
        bindingRecordVersion: binding.recordVersion,
        confirmedAt: binding.confirmedAt.toISOString(),
      });
    }

    return { flat: mapped, authority, diagnostics };
  }

  private async calculate(
    businessId: string,
    version: VersionRow,
    submissionPins?: Map<string, string>,
    options?: {
      scope?: RecipeCostScope;
      outletId?: string | null;
      strict?: boolean;
    },
  ) {
    const scope = await this.resolveCostScope(
      businessId,
      options?.scope ?? 'BUSINESS',
      options?.outletId ?? null,
    );
    const strict = options?.strict !== false;
    const calculationTimestamp = new Date();

    const recipe = await this.recipe(businessId, version.recipeId);
    const recipeOutletAssignment =
      scope.scope === 'OUTLET'
        ? await this.prisma.recipeCostingOutletAssignment.findUnique({
            where: {
              businessId_recipeId_outletId: {
                businessId,
                recipeId: recipe.id,
                outletId: scope.outletId!,
              },
            },
            select: {
              id: true,
              isActive: true,
              recordVersion: true,
              profileMode: true,
              outletMenuItemId: true,
              pinnedVersionId: true,
            },
          })
        : null;
    if (scope.scope === 'OUTLET' && !recipeOutletAssignment?.isActive) {
      throw new BadRequestException({
        code: 'RECIPE_OUTLET_ASSIGNMENT_REQUIRED',
        message:
          'This Recipe is not in use by the selected outlet. Add it from another outlet before calculating operational cost.',
        recipeId: recipe.id,
        outletId: scope.outletId,
      });
    }

    const effectiveMenuItemId =
      scope.scope === 'OUTLET' &&
      version.scope === 'OUTLET' &&
      version.outletId === scope.outletId &&
      version.destinationMenuItemId
        ? version.destinationMenuItemId
        : scope.scope === 'OUTLET' && recipeOutletAssignment?.outletMenuItemId
          ? recipeOutletAssignment.outletMenuItemId
          : recipe.menuItemId;
    const menuItem = await this.prisma.menuItem.findFirst({
      where: { id: effectiveMenuItemId, businessId, isDeleted: false },
      select: {
        id: true,
        name: true,
        price: true,
        isAvailable: true,
        updatedAt: true,
      },
    });
    if (!menuItem) throw new NotFoundException('Menu item not found');

    let effectiveMenuPrice = menuItem.price;
    let menuAuthority: Record<string, unknown> = {
      menuItemId: menuItem.id,
      sourceRecipeMenuItemId: recipe.menuItemId,
      scope: 'BUSINESS',
      assigned: true,
      available: menuItem.isAvailable,
      effectivePriceSource: 'MENU_ITEM_PRICE',
      effectivePrice: this.decimal(menuItem.price).toFixed(2),
      authorityUpdatedAt: menuItem.updatedAt.toISOString(),
    };
    if (scope.scope === 'OUTLET') {
      await this.assertVersionSubRecipesAvailableInOutlet(
        businessId,
        version.id,
        scope.outletId!,
      );

      const outletAssignment =
        await this.prisma.menuItemOutletAssignment.findFirst({
          where: {
            businessId,
            menuItemId: menuItem.id,
            outletId: scope.outletId!,
          },
          select: {
            id: true,
            isAvailable: true,
            showInPOS: true,
            priceOverride: true,
            recordVersion: true,
            updatedAt: true,
          },
        });
      if (!outletAssignment) {
        throw new BadRequestException({
          code: 'RECIPE_OUTLET_MENU_MAPPING_REQUIRED',
          message:
            'Choose a Menu item already assigned to this outlet before calculating operational Recipe cost.',
          menuItemId: menuItem.id,
          outletId: scope.outletId,
        });
      }
      if (!outletAssignment.isAvailable) {
        throw new BadRequestException({
          code: 'RECIPE_OUTLET_MENU_UNAVAILABLE',
          message:
            'The destination Menu item is unavailable for the selected outlet.',
          menuItemId: menuItem.id,
          outletId: scope.outletId,
        });
      }
      effectiveMenuPrice = outletAssignment.priceOverride;
      menuAuthority = {
        menuItemId: menuItem.id,
        sourceRecipeMenuItemId: recipe.menuItemId,
        scope: 'OUTLET',
        outletId: scope.outletId,
        assignmentId: outletAssignment.id,
        assigned: true,
        available: outletAssignment.isAvailable,
        showInPOS: outletAssignment.showInPOS,
        recordVersion: outletAssignment.recordVersion,
        effectivePriceSource: 'OUTLET_SELLING_PRICE',
        effectivePrice: this.decimal(effectiveMenuPrice).toFixed(2),
        authorityUpdatedAt: outletAssignment.updatedAt.toISOString(),
        menuItemAuthorityUpdatedAt: menuItem.updatedAt.toISOString(),
        recipeOutletProfileMode: recipeOutletAssignment?.profileMode ?? null,
      };
    }

    const sourceFlat = await this.flattenVersion(
      businessId,
      version,
      new Set<string>(),
      submissionPins,
    );
    const mappedAuthority =
      scope.scope === 'OUTLET' && version.scope !== 'OUTLET'
        ? await this.mapFlatIngredientsForOutlet(
            businessId,
            scope.outletId!,
            sourceFlat,
          )
        : {
            flat: sourceFlat,
            authority: [] as Array<Record<string, unknown>>,
            diagnostics: [] as Array<{
              code: string;
              inventoryItemId?: string;
              inventoryItemName?: string;
              message: string;
            }>,
          };
    const flat = mappedAuthority.flat;
    const lines: CostLine[] = [];
    const diagnostics: Array<{
      code: string;
      inventoryItemId?: string;
      inventoryItemName?: string;
      message: string;
    }> = [...mappedAuthority.diagnostics];
    let ingredientCost = new Prisma.Decimal(0);
    let basisAt: Date | null = null;
    let latestBasisAt: Date | null = null;

    for (const [itemId, quantity] of [...flat.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const replacement = await this.replacementUnitCost(
        businessId,
        itemId,
        scope,
      );
      if (!replacement.cost || !replacement.source) {
        diagnostics.push({
          code: 'COST_SOURCE_UNAVAILABLE',
          inventoryItemId: itemId,
          inventoryItemName: replacement.itemName,
          message:
            replacement.diagnostic ??
            `No governed cost source is available for ${replacement.itemName}`,
        });
        lines.push({
          inventoryItemId: itemId,
          inventoryItemName: replacement.itemName,
          stockUnitId: replacement.stockUnitId,
          stockUnitValue: replacement.stockUnitValue,
          quantity: quantity.toFixed(6),
          replacementUnitCost: null,
          totalCost: null,
          costSource: null,
          sourceBasisAt: null,
          sourceReferenceId: null,
          sourceReferenceLabel: null,
          fallbackDepth: null,
          attempts: replacement.attempts,
          diagnostic: replacement.diagnostic,
        });
        continue;
      }

      const total = quantity.mul(replacement.cost);
      ingredientCost = ingredientCost.plus(total);
      if (replacement.basisAt) {
        if (!basisAt || replacement.basisAt.getTime() < basisAt.getTime()) {
          basisAt = replacement.basisAt;
        }
        if (
          !latestBasisAt ||
          replacement.basisAt.getTime() > latestBasisAt.getTime()
        ) {
          latestBasisAt = replacement.basisAt;
        }
      }
      lines.push({
        inventoryItemId: itemId,
        inventoryItemName: replacement.itemName,
        stockUnitId: replacement.stockUnitId,
        stockUnitValue: replacement.stockUnitValue,
        quantity: quantity.toFixed(6),
        replacementUnitCost: replacement.cost.toFixed(6),
        totalCost: total.toFixed(6),
        costSource: replacement.source,
        sourceBasisAt: this.timestampValue(replacement.basisAt),
        sourceReferenceId: replacement.referenceId,
        sourceReferenceLabel: replacement.referenceLabel,
        fallbackDepth: replacement.fallbackDepth,
        attempts: replacement.attempts,
        diagnostic: null,
      });
    }

    const complete = diagnostics.length === 0;
    if (strict && !complete) {
      throw new BadRequestException(
        `Cost authority is incomplete: ${diagnostics
          .map((row) => row.inventoryItemName ?? row.inventoryItemId ?? 'ingredient')
          .join(', ')}`,
      );
    }

    const outputQuantity = this.decimal(version.outputQuantity);
    const portionCount = this.decimal(version.portionCount);
    if (outputQuantity.lte(0) || portionCount.lte(0)) {
      throw new BadRequestException(
        'Yield and portion count must be greater than zero',
      );
    }

    const adjustedBatchCost = ingredientCost;
    const outputUnitCost = adjustedBatchCost.div(outputQuantity);
    const portionCost = adjustedBatchCost.div(portionCount);
    const menuPrice = this.decimal(effectiveMenuPrice);
    const foodCostPercent =
      menuPrice.gt(0)
        ? portionCost.div(menuPrice).mul(100)
        : new Prisma.Decimal(0);
    const grossMarginAmount = menuPrice.minus(portionCost);
    const grossMarginPercent =
      menuPrice.gt(0)
        ? grossMarginAmount.div(menuPrice).mul(100)
        : new Prisma.Decimal(0);

    const ingredients = await this.ingredients(businessId, version.id);
    const subRecipeDependencies = ingredients
      .filter((row) => row.componentType === 'SUB_RECIPE')
      .map((row) => ({
        ingredientId: row.id,
        subRecipeId: row.subRecipeId,
        pinnedVersionId:
          row.subRecipeVersionId ?? submissionPins?.get(row.id) ?? null,
        pinnedVersionNo: row.subRecipeVersionNo ?? null,
        quantity: this.decimal(row.quantity).toFixed(6),
        unitId: row.unitId,
        unitLabel: row.unitLabel,
        wastePercent: this.decimal(row.wastePercent).toFixed(4),
        rollupAuthority:
          'Pinned sub-recipe is flattened to canonical inventory ingredients before cost resolution',
      }));

    const sourceCounts = lines.reduce<Record<string, number>>((acc, line) => {
      const key = line.costSource ?? 'UNRESOLVED';
      acc[key] = (acc[key] ?? 0) + 1;
      return acc;
    }, {});

    const costAuthority = {
      scope,
      sourceOrder: [
        'WEIGHTED_INVENTORY_COST',
        'LATEST_APPROVED_PURCHASE',
        'STANDARD_COST',
        'MANUAL_CONTROLLED_FALLBACK',
      ] as RecipeCostSource[],
      complete,
      basisTimestamp: this.timestampValue(basisAt),
      latestBasisTimestamp: this.timestampValue(latestBasisAt),
      calculationTimestamp: calculationTimestamp.toISOString(),
      sourceCounts,
      diagnostics,
      menuAuthority,
      ingredientMappingAuthority: mappedAuthority.authority,
    };

    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify({
          businessId,
          recipeId: recipe.id,
          versionId: version.id,
          costAuthority,
          lines,
          subRecipeDependencies,
          outputQuantity: outputQuantity.toString(),
          portionCount: portionCount.toString(),
          menuPrice: menuPrice.toString(),
        }),
      )
      .digest('hex');

    return {
      recipeId: recipe.id,
      recipeVersionId: version.id,
      menuItemId: menuItem.id,
      menuItemName: menuItem.name,
      ingredientCost,
      adjustedBatchCost,
      outputUnitCost,
      portionCost,
      menuPrice,
      foodCostPercent,
      grossMarginAmount,
      grossMarginPercent,
      contributionAmount: grossMarginAmount,
      sourceFingerprint: fingerprint,
      costAuthority,
      breakdown: {
        lines,
        subRecipeDependencies,
        outputQuantity: outputQuantity.toString(),
        outputUnitId: version.outputUnitId,
        outputUnitLabel: version.outputUnitLabel,
        portionCount: portionCount.toString(),
        preparationLossPercent: this.decimal(
          version.preparationLossPercent,
        ).toString(),
        contributionAmount: grossMarginAmount.toString(),
        menuAuthority,
        ingredientMappingAuthority: mappedAuthority.authority,
        costAuthority,
      },
      flattened: flat,
    };
  }

  async previewCost(
    businessId: string,
    versionId: string,
    query: RecipeCostPreviewQueryDto = {},
  ) {
    const version = await this.version(businessId, versionId);
    const scope = await this.resolveCostScope(
      businessId,
      query.scope ?? (query.outletId ? 'OUTLET' : 'BUSINESS'),
      query.outletId ?? null,
    );

    try {
      const result = await this.calculate(
        businessId,
        version,
        undefined,
        {
          scope: scope.scope,
          outletId: scope.outletId,
          strict: false,
        },
      );
      return {
        ...result,
        ingredientCost: result.ingredientCost.toFixed(6),
        adjustedBatchCost: result.adjustedBatchCost.toFixed(6),
        outputUnitCost: result.outputUnitCost.toFixed(6),
        portionCost: result.portionCost.toFixed(6),
        menuPrice: result.menuPrice.toFixed(2),
        foodCostPercent: result.foodCostPercent.toFixed(4),
        grossMarginAmount: result.grossMarginAmount.toFixed(6),
        grossMarginPercent: result.grossMarginPercent.toFixed(4),
        contributionAmount: result.contributionAmount.toFixed(6),
        flattened: undefined,
      };
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      const message =
        typeof error.getResponse() === 'string'
          ? String(error.getResponse())
          : String((error.getResponse() as any)?.message ?? error.message);
      return {
        recipeId: version.recipeId,
        recipeVersionId: version.id,
        ingredientCost: null,
        adjustedBatchCost: null,
        outputUnitCost: null,
        portionCost: null,
        menuPrice: null,
        foodCostPercent: null,
        grossMarginAmount: null,
        grossMarginPercent: null,
        contributionAmount: null,
        sourceFingerprint: null,
        breakdown: null,
        costAuthority: {
          scope,
          sourceOrder: [
            'WEIGHTED_INVENTORY_COST',
            'LATEST_APPROVED_PURCHASE',
            'STANDARD_COST',
            'MANUAL_CONTROLLED_FALLBACK',
          ],
          complete: false,
          basisTimestamp: null,
          calculationTimestamp: new Date().toISOString(),
          sourceCounts: {},
          diagnostics: [
            {
              code: message.toLowerCase().includes('unit conversion')
                ? 'UOM_CONVERSION_MISSING'
                : 'COST_CALCULATION_BLOCKED',
              message,
            },
          ],
        },
      };
    }
  }


  async baselineMissingLegacyApprovedCostSnapshots() {
    const targets = await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
      SELECT v.*
      FROM "RecipeCostingVersion" v
      JOIN "RecipeCostingRecipe" r
        ON r."id" = v."recipeId"
       AND r."businessId" = v."businessId"
      WHERE v."status" = 'APPROVED'
        AND r."status" = 'ACTIVE'
        AND r."currentVersionNo" = v."versionNo"
        AND (
          v."id" LIKE 'rcv_legacy_%'
          OR r."id" LIKE 'rcp_legacy_%'
          OR v."decisionReason" = 'SYSTEM_LEGACY_BACKFILL'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM "RecipeCostingSnapshot" cs
          WHERE cs."businessId" = v."businessId"
            AND cs."recipeVersionId" = v."id"
            AND cs."scope" = 'BUSINESS'
            AND cs."outletId" IS NULL
        )
      ORDER BY v."businessId" ASC, v."recipeId" ASC, v."versionNo" ASC
    `);

    const prepared: Array<{
      version: VersionRow;
      recipe: RecipeRow;
      cost: any;
    }> = [];

    for (const version of targets) {
      const recipe = await this.recipe(version.businessId, version.recipeId);
      const cost = await this.calculate(version.businessId, version);
      prepared.push({ version, recipe, cost });
    }

    const applied = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
        WITH advisory_lock AS (
          SELECT pg_advisory_xact_lock(
            CAST(hashtext('softzeno:recipe-costing:legacy-cost-snapshot-baseline') AS bigint)
          )
        )
        SELECT 1::int AS "acquired"
        FROM advisory_lock
      `);

      let created = 0;
      let skippedExisting = 0;

      for (const target of prepared) {
        const breakdownJson = this.json(target.cost.breakdown);
        const inserted = await tx.$executeRaw(Prisma.sql`
          INSERT INTO "RecipeCostingSnapshot"
            ("id","businessId","scope","outletId","recipeId","recipeVersionId","menuItemId","ingredientCost",
             "adjustedBatchCost","outputUnitCost","portionCost","menuPrice",
             "foodCostPercent","grossMarginAmount","grossMarginPercent",
             "sourceFingerprint","breakdown","calculatedByUserId","calculatedAt")
          SELECT
            ${randomUUID()}, ${target.version.businessId}, 'BUSINESS', NULL,
            ${target.recipe.id}, ${target.version.id}, ${target.recipe.menuItemId},
            ${target.cost.ingredientCost}, ${target.cost.adjustedBatchCost},
            ${target.cost.outputUnitCost}, ${target.cost.portionCost}, ${target.cost.menuPrice},
            ${target.cost.foodCostPercent}, ${target.cost.grossMarginAmount},
            ${target.cost.grossMarginPercent}, ${target.cost.sourceFingerprint},
            ${breakdownJson}::jsonb, NULL, CURRENT_TIMESTAMP
          WHERE NOT EXISTS (
            SELECT 1
            FROM "RecipeCostingSnapshot" existing
            WHERE existing."businessId" = ${target.version.businessId}
              AND existing."recipeVersionId" = ${target.version.id}
              AND existing."scope" = 'BUSINESS'
              AND existing."outletId" IS NULL
          )
        `);

        if (inserted === 1) {
          created += 1;
          await this.auditEvent(tx, {
            businessId: target.version.businessId,
            recipeId: target.recipe.id,
            versionId: target.version.id,
            action: 'LEGACY_COST_SNAPSHOT_BASELINED',
            actorUserId: null,
            reason: 'SYSTEM_LEGACY_COST_BASELINE',
            metadata: {
              versionNo: target.version.versionNo,
              sourceFingerprint: target.cost.sourceFingerprint,
              portionCost: target.cost.portionCost.toString(),
              foodCostPercent: target.cost.foodCostPercent.toString(),
              baselineKind: 'CURRENT_AUTHORITATIVE_LEGACY_BASELINE',
              historicalApprovalCostReconstructed: false,
            },
          });
        } else {
          skippedExisting += 1;
        }
      }

      return { created, skippedExisting };
    });

    const remainingRows = await this.prisma.$queryRaw<Array<{ count: bigint }>>(
      Prisma.sql`
        SELECT COUNT(*)::bigint AS count
        FROM "RecipeCostingVersion" v
        JOIN "RecipeCostingRecipe" r
          ON r."id" = v."recipeId"
         AND r."businessId" = v."businessId"
        WHERE v."status" = 'APPROVED'
          AND r."status" = 'ACTIVE'
          AND r."currentVersionNo" = v."versionNo"
          AND (
            v."id" LIKE 'rcv_legacy_%'
            OR r."id" LIKE 'rcp_legacy_%'
            OR v."decisionReason" = 'SYSTEM_LEGACY_BACKFILL'
          )
          AND NOT EXISTS (
            SELECT 1
            FROM "RecipeCostingSnapshot" cs
            WHERE cs."businessId" = v."businessId"
              AND cs."recipeVersionId" = v."id"
              AND cs."scope" = 'BUSINESS'
              AND cs."outletId" IS NULL
          )
      `,
    );

    return {
      eligibleMissingBefore: targets.length,
      prepared: prepared.length,
      created: applied.created,
      skippedExisting: applied.skippedExisting,
      remainingMissing: Number(remainingRows[0]?.count ?? 0),
    };
  }

  async submitVersion(
    actor: Actor,
    versionId: string,
    dto: RecipeCostingActionDto,
    outletId: string,
  ) {
    const current = await this.version(actor.businessId, versionId);
    const recipe = await this.ensureRecipeWritable(actor.businessId, current.recipeId);
    if (current.scope === 'OUTLET' && current.outletId !== outletId) {
      throw new ForbiddenException('This outlet Recipe draft belongs to another outlet.');
    }
    await this.assertVersionSubRecipesAvailableInOutlet(
      actor.businessId,
      current.id,
      outletId,
    );
    if (current.status !== 'DRAFT') {
      throw new ConflictException('Only working drafts can be submitted');
    }
    if (current.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Working draft changed. Refresh and try again.');
    }

    const localMenuItemId = current.scope === 'OUTLET'
      ? current.destinationMenuItemId
      : recipe.menuItemId;
    if (current.scope === 'OUTLET') {
      if (!localMenuItemId) {
        throw new ConflictException('Outlet Recipe draft requires a destination Menu item before submission.');
      }
      await this.validateExchangeMenu(
        actor.businessId,
        outletId,
        localMenuItemId,
        true,
      );
      await this.assertVersionInventoryItemsAvailableInOutlet(
        actor.businessId,
        current.id,
        outletId,
      );
    }

    const dependencyPins = await this.resolveSubmissionDependencyPins(
      actor.businessId,
      versionId,
    );
    await this.calculate(
      actor.businessId,
      current,
      dependencyPins,
      current.scope === 'OUTLET'
        ? { scope: 'OUTLET', outletId, strict: true }
        : undefined,
    );

    const dependencyFingerprint = createHash('sha256')
      .update(
        JSON.stringify(
          [...dependencyPins.entries()].sort(([a], [b]) => a.localeCompare(b)),
        ),
      )
      .digest('hex');

    await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, recipe.id);
      await this.lockMenuItemLifecycleTx(tx, actor.businessId, localMenuItemId!);
      await this.assertLinkedMenuItemOperationalTx(
        tx,
        actor.businessId,
        localMenuItemId!,
        'submitting this working draft for approval',
      );

      if (current.scope === 'OUTLET') {
        const menuAuthority = await tx.menuItemOutletAssignment.findFirst({
          where: {
            businessId: actor.businessId,
            outletId,
            menuItemId: localMenuItemId!,
            isAvailable: true,
            menuItem: { isDeleted: false },
          },
          select: { id: true },
        });
        if (!menuAuthority) {
          throw new ConflictException('Destination Menu assignment changed before submission. Refresh and try again.');
        }
      }

      for (const [ingredientId, pinnedVersionId] of dependencyPins) {
        const pinned = await tx.$executeRaw(Prisma.sql`
          UPDATE "RecipeCostingIngredient"
          SET "subRecipeVersionId" = ${pinnedVersionId},
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${ingredientId}
            AND "businessId" = ${actor.businessId}
            AND "recipeVersionId" = ${versionId}
            AND "componentType" = 'SUB_RECIPE'
        `);
        if (pinned !== 1) {
          throw new ConflictException(
            'Recipe dependency changed while submitting. Refresh and try again.',
          );
        }
      }
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "status" = 'SUBMITTED',
            "submittedAt" = CURRENT_TIMESTAMP,
            "submittedByUserId" = ${actor.userId},
            "decisionReason" = NULL,
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${versionId}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'DRAFT'
          AND "recordVersion" = ${dto.expectedVersion}
      `);
      if (changed !== 1) throw new ConflictException('Working draft changed');
      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: current.recipeId,
        versionId,
        action: 'WORKING_DRAFT_SUBMITTED',
        actorUserId: actor.userId,
        reason: this.clean(dto.reason),
        metadata: {
          scope: current.scope,
          outletId: current.outletId,
          destinationMenuItemId: localMenuItemId,
          pinnedSubRecipeCount: dependencyPins.size,
          dependencyFingerprint,
        },
      });
    });

    return this.detail(actor.businessId, current.recipeId, { outletId });
  }

  private async synchronizeLegacyProjection(
    tx: Prisma.TransactionClient,
    context: { businessId: string; actorUserId: string | null },
    recipe: RecipeRow,
    version: VersionRow,
    flat: Map<string, Prisma.Decimal>,
  ) {
    await tx.inventoryRecipeIngredient.updateMany({
      where: {
        businessId: context.businessId,
        menuItemId: recipe.menuItemId,
        isActive: true,
      },
      data: { isActive: false },
    });

    for (const [inventoryItemId, quantity] of flat) {
      const item = await tx.inventoryItem.findFirst({
        where: {
          id: inventoryItemId,
          businessId: context.businessId,
          isActive: true,
          isTrashed: false,
        },
        select: {
          id: true,
          stockUnitId: true,
          stockUnit: { select: { value: true } },
        },
      });
      if (!item?.stockUnitId || !item.stockUnit) {
        throw new BadRequestException('Inventory item stock-unit setup changed during approval');
      }

      const existing = await tx.inventoryRecipeIngredient.findFirst({
        where: {
          businessId: context.businessId,
          menuItemId: recipe.menuItemId,
          inventoryItemId,
        },
        select: { id: true },
      });
      if (existing) {
        await tx.inventoryRecipeIngredient.update({
          where: { id: existing.id },
          data: {
            quantity,
            unit: item.stockUnit.value,
            wastePercent: new Prisma.Decimal(0),
            isActive: true,
          },
        });
      } else {
        await tx.inventoryRecipeIngredient.create({
          data: {
            businessId: context.businessId,
            menuItemId: recipe.menuItemId,
            inventoryItemId,
            quantity,
            unit: item.stockUnit.value,
            wastePercent: new Prisma.Decimal(0),
            isActive: true,
          },
        });
      }
    }

    await this.auditEvent(tx, {
      businessId: context.businessId,
      recipeId: recipe.id,
      versionId: version.id,
      action: 'LEGACY_POS_PROJECTION_SYNCHRONIZED',
      actorUserId: context.actorUserId,
      metadata: {
        menuItemId: recipe.menuItemId,
        flattenedIngredientCount: flat.size,
        projection: 'InventoryRecipeIngredient',
      },
    });
  }

  private async activationPlanTx(
    tx: Prisma.TransactionClient,
    businessId: string,
    dto: RecipeCostingApproveDto,
  ) {
    const calendar = await this.businessCalendarDateTx(tx, businessId);
    const mode =
      dto.activationMode === 'SCHEDULED'
        ? 'BUSINESS_DAY_START'
        : dto.activationMode;

    if (mode === 'NOW') {
      const rows = await tx.$queryRaw<Array<{
        instant: Date;
        localDate: string;
        localTime: string;
      }>>(Prisma.sql`
        SELECT
          CURRENT_TIMESTAMP AS instant,
          to_char(CURRENT_TIMESTAMP AT TIME ZONE ${calendar.timezone}, 'YYYY-MM-DD') AS "localDate",
          to_char(CURRENT_TIMESTAMP AT TIME ZONE ${calendar.timezone}, 'HH24:MI') AS "localTime"
      `);
      const resolved = rows[0];
      if (!resolved?.instant) {
        throw new ConflictException('Current activation time authority is unavailable');
      }
      return {
        mode: 'NOW' as const,
        compatibilityDate: calendar.businessDate,
        localDate: String(resolved.localDate ?? calendar.businessDate),
        localTime: String(resolved.localTime ?? ''),
        timezone: calendar.timezone,
        cutoffTime: calendar.cutoffTime,
        source: calendar.source,
        scheduledAt: resolved.instant,
      };
    }

    const localDate = this.dateOnly(dto.effectiveDate ?? '');
    const localTime =
      mode === 'BUSINESS_DAY_START'
        ? calendar.cutoffTime
        : this.timeOnly(dto.effectiveTime ?? '');
    const scheduledAt = await this.resolveLocalInstantTx(
      tx,
      localDate,
      localTime,
      calendar.timezone,
    );
    const nowRows = await tx.$queryRaw<Array<{ now: Date }>>(Prisma.sql`
      SELECT CURRENT_TIMESTAMP AS now
    `);
    const now = nowRows[0]?.now ?? new Date();
    if (scheduledAt.getTime() <= now.getTime()) {
      throw new BadRequestException(
        mode === 'BUSINESS_DAY_START'
          ? `Start-of-business-day activation must resolve to a future instant in ${calendar.timezone}`
          : `Exact activation time must be in the future in ${calendar.timezone}`,
      );
    }

    return {
      mode: mode as 'BUSINESS_DAY_START' | 'EXACT_TIME',
      compatibilityDate: localDate,
      localDate,
      localTime,
      timezone: calendar.timezone,
      cutoffTime: calendar.cutoffTime,
      source: calendar.source,
      scheduledAt,
    };
  }

  private async claimScheduledActivationAttempt(input: {
    businessId: string;
    recipeId: string;
    versionId: string;
    manualRetry: boolean;
  }) {
    return this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, input.businessId, input.recipeId);
      const rows = await tx.$queryRaw<VersionRow[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${input.businessId}
          AND "recipeId" = ${input.recipeId}
          AND "id" = ${input.versionId}
        LIMIT 1
      `);
      const current = rows[0];
      if (
        !current ||
        current.status !== 'APPROVED' ||
        current.effectiveFromAt ||
        !current.scheduledEffectiveAt
      ) {
        return null;
      }

      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>(Prisma.sql`
        SELECT CURRENT_TIMESTAMP AS now
      `);
      const now = nowRows[0]?.now ?? new Date();
      if (current.scheduledEffectiveAt.getTime() > now.getTime()) {
        return null;
      }

      if (!input.manualRetry && current.activationLastAttemptAt) {
        const nextAllowed =
          current.activationLastAttemptAt.getTime() +
          this.retryDelayMs(current.activationAttemptCount);
        if (now.getTime() < nextAllowed) {
          return null;
        }
      }

      const claimed = await tx.$queryRaw<VersionRow[]>(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "activationAttemptCount" = "activationAttemptCount" + 1,
            "activationLastAttemptAt" = CURRENT_TIMESTAMP,
            "activationError" = NULL,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${input.businessId}
          AND "recipeId" = ${input.recipeId}
          AND "id" = ${input.versionId}
          AND "status" = 'APPROVED'
          AND "effectiveFromAt" IS NULL
          AND "scheduledEffectiveAt" IS NOT NULL
        RETURNING *
      `);
      return claimed[0] ?? null;
    });
  }

  private async recordScheduledActivationFailure(input: {
    businessId: string;
    recipeId: string;
    versionId: string;
    actorUserId: string | null;
    source: 'AUTOMATIC' | 'MANUAL_RETRY';
    error: unknown;
  }) {
    const message = this.activationErrorMessage(input.error);
    await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<Array<{
        activationAttemptCount: number;
        activationLastAttemptAt: Date | null;
        scheduledEffectiveAt: Date | null;
      }>>(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "activationError" = ${message},
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${input.businessId}
          AND "recipeId" = ${input.recipeId}
          AND "id" = ${input.versionId}
          AND "status" = 'APPROVED'
          AND "effectiveFromAt" IS NULL
        RETURNING "activationAttemptCount", "activationLastAttemptAt", "scheduledEffectiveAt"
      `);
      const row = rows[0];
      if (!row) return;
      const retryBase = row.activationLastAttemptAt?.getTime() ?? Date.now();
      const retryAfter = new Date(
        retryBase + this.retryDelayMs(row.activationAttemptCount),
      );
      await this.auditEvent(tx, {
        businessId: input.businessId,
        recipeId: input.recipeId,
        versionId: input.versionId,
        action: 'VERSION_ACTIVATION_FAILED',
        actorUserId: input.actorUserId,
        reason: message,
        metadata: {
          activationSource: input.source,
          attemptCount: row.activationAttemptCount,
          scheduledEffectiveAt: this.timestampValue(row.scheduledEffectiveAt),
          retryNotBefore: retryAfter.toISOString(),
        },
      });
    });
  }

  private async activateScheduledOutletVersionAuthority(
    claimed: VersionRow,
    input: {
      businessId: string;
      recipeId: string;
      versionId: string;
      actorUserId: string | null;
      reason?: string | null;
      source: 'AUTOMATIC' | 'MANUAL_RETRY';
    },
  ) {
    if (claimed.scope !== 'OUTLET' || !claimed.outletId) {
      throw new ConflictException('Outlet scheduled activation authority is incomplete.');
    }
    const outletId = claimed.outletId;
    const destinationMenuItemId = claimed.destinationMenuItemId;
    if (!destinationMenuItemId) {
      throw new ConflictException('Scheduled outlet Recipe version has no destination Menu mapping.');
    }

    await this.assertVersionSubRecipesAvailableInOutlet(
      input.businessId,
      claimed.id,
      outletId,
    );
    await this.assertVersionInventoryItemsAvailableInOutlet(
      input.businessId,
      claimed.id,
      outletId,
    );
    await this.calculate(
      input.businessId,
      claimed,
      undefined,
      { scope: 'OUTLET', outletId, strict: true },
    );

    return this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, input.businessId, input.recipeId);
      await this.lockMenuItemLifecycleTx(tx, input.businessId, destinationMenuItemId);
      const currentRows = await tx.$queryRaw<VersionRow[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${input.businessId}
          AND "recipeId" = ${input.recipeId}
          AND "id" = ${input.versionId}
          AND "scope" = 'OUTLET'
          AND "outletId" = ${outletId}
        LIMIT 1
        FOR UPDATE
      `);
      const current = currentRows[0];
      if (
        !current ||
        current.status !== 'APPROVED' ||
        current.effectiveFromAt ||
        !current.scheduledEffectiveAt
      ) {
        return false;
      }
      const nowRows = await tx.$queryRaw<Array<{ now: Date }>>(Prisma.sql`
        SELECT CURRENT_TIMESTAMP AS now
      `);
      const now = nowRows[0]?.now ?? new Date();
      if (current.scheduledEffectiveAt.getTime() > now.getTime()) return false;

      const menuAuthority = await tx.menuItemOutletAssignment.findFirst({
        where: {
          businessId: input.businessId,
          outletId,
          menuItemId: destinationMenuItemId,
          isAvailable: true,
          menuItem: { isDeleted: false },
        },
        select: { id: true },
      });
      if (!menuAuthority) {
        throw new ConflictException('Destination Menu is not operational at the scheduled activation time.');
      }

      const assignmentRows = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingOutletAssignment"
        WHERE "businessId" = ${input.businessId}
          AND "recipeId" = ${input.recipeId}
          AND "outletId" = ${outletId}
          AND "isActive" = true
        LIMIT 1
        FOR UPDATE
      `);
      const assignment = assignmentRows[0];
      if (!assignment) throw new ConflictException('Outlet Recipe assignment is no longer active.');

      const previousRows = assignment.activeOutletVersionId
        ? await tx.$queryRaw<VersionRow[]>(Prisma.sql`
            SELECT *
            FROM "RecipeCostingVersion"
            WHERE "businessId" = ${input.businessId}
              AND "id" = ${assignment.activeOutletVersionId}
              AND "scope" = 'OUTLET'
              AND "outletId" = ${outletId}
              AND "status" = 'APPROVED'
              AND "effectiveToAt" IS NULL
            LIMIT 1
          `)
        : [];
      const previous = previousRows[0] ?? null;
      const boundary = current.scheduledEffectiveAt;
      if (
        previous?.effectiveFromAt &&
        boundary.getTime() <= previous.effectiveFromAt.getTime()
      ) {
        throw new ConflictException('Scheduled outlet effective time must be after the active outlet version.');
      }
      const compatibilityDate =
        this.dateValue(current.scheduledEffectiveDate) || this.dateValue(boundary);

      if (previous) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "RecipeCostingVersion"
          SET "status" = 'RETIRED',
              "effectiveTo" = CAST(${compatibilityDate} AS date),
              "effectiveToAt" = ${boundary},
              "recordVersion" = "recordVersion" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${previous.id}
            AND "businessId" = ${input.businessId}
            AND "scope" = 'OUTLET'
            AND "outletId" = ${outletId}
            AND "status" = 'APPROVED'
            AND "effectiveToAt" IS NULL
        `);
      }

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "effectiveFrom" = CAST(${compatibilityDate} AS date),
            "effectiveFromAt" = ${boundary},
            "effectiveTo" = NULL,
            "effectiveToAt" = NULL,
            "activatedAt" = CURRENT_TIMESTAMP,
            "activatedByUserId" = ${input.actorUserId},
            "activationError" = NULL,
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${input.versionId}
          AND "businessId" = ${input.businessId}
          AND "scope" = 'OUTLET'
          AND "outletId" = ${outletId}
          AND "status" = 'APPROVED'
          AND "effectiveFromAt" IS NULL
          AND "scheduledEffectiveAt" = ${boundary}
      `);
      if (changed !== 1) return false;

      await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingOutletAssignment"
        SET "profileMode" = ${current.outletProfileMode ?? 'OUTLET_VARIANT'}::"RecipeCostingOutletProfileMode",
            "outletMenuItemId" = ${destinationMenuItemId},
            "activeOutletVersionId" = ${current.id},
            "pinnedVersionId" = ${current.outletProfileMode === 'PINNED_VERSION' ? current.sourceVersionId : null},
            "sourceVersionId" = ${current.sourceVersionId},
            "sourceOutletId" = ${current.sourceOutletId},
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${assignment.id}
          AND "businessId" = ${input.businessId}
          AND "outletId" = ${outletId}
      `);

      await this.auditEvent(tx, {
        businessId: input.businessId,
        recipeId: input.recipeId,
        versionId: current.id,
        action: 'OUTLET_VERSION_ACTIVATED',
        actorUserId: input.actorUserId,
        reason: this.clean(input.reason),
        metadata: {
          activationSource: input.source,
          outletId,
          outletVersionNo: current.outletVersionNo,
          scheduledEffectiveAt: boundary.toISOString(),
          effectiveFromAt: boundary.toISOString(),
          supersededOutletVersionNo: previous?.outletVersionNo ?? null,
          sourceVersionId: current.sourceVersionId,
          destinationMenuItemId,
        },
      });
      return true;
    });
  }

  private async activateScheduledVersionAuthority(input: {
    businessId: string;
    recipeId: string;
    versionId: string;
    actorUserId: string | null;
    reason?: string | null;
    source: 'AUTOMATIC' | 'MANUAL_RETRY';
  }) {
    const claimed = await this.claimScheduledActivationAttempt({
      businessId: input.businessId,
      recipeId: input.recipeId,
      versionId: input.versionId,
      manualRetry: input.source === 'MANUAL_RETRY',
    });
    if (!claimed) return false;

    try {
      if (claimed.scope === 'OUTLET') {
        return await this.activateScheduledOutletVersionAuthority(claimed, input);
      }
      const flat = await this.flattenVersion(
        input.businessId,
        claimed,
        new Set(),
      );

      const activated = await this.prisma.$transaction(async (tx) => {
        await this.lockRecipeTx(tx, input.businessId, input.recipeId);
        const versionRows = await tx.$queryRaw<VersionRow[]>(Prisma.sql`
          SELECT *
          FROM "RecipeCostingVersion"
          WHERE "businessId" = ${input.businessId}
            AND "recipeId" = ${input.recipeId}
            AND "id" = ${input.versionId}
          LIMIT 1
        `);
        const current = versionRows[0];
        if (
          !current ||
          current.status !== 'APPROVED' ||
          current.effectiveFromAt ||
          !current.scheduledEffectiveAt
        ) {
          return false;
        }

        const nowRows = await tx.$queryRaw<Array<{ now: Date }>>(Prisma.sql`
          SELECT CURRENT_TIMESTAMP AS now
        `);
        const now = nowRows[0]?.now ?? new Date();
        if (current.scheduledEffectiveAt.getTime() > now.getTime()) {
          return false;
        }

        const recipeRows = await tx.$queryRaw<RecipeRow[]>(Prisma.sql`
          SELECT *
          FROM "RecipeCostingRecipe"
          WHERE "businessId" = ${input.businessId}
            AND "id" = ${input.recipeId}
          LIMIT 1
        `);
        const recipe = recipeRows[0];
        if (!recipe) throw new NotFoundException('Recipe not found');
        if (recipe.status === 'ARCHIVED') {
          throw new ConflictException(
            'Scheduled recipe activation is blocked while the recipe is archived',
          );
        }

        await this.lockMenuItemLifecycleTx(
          tx,
          input.businessId,
          recipe.menuItemId,
        );
        await this.assertLinkedMenuItemOperationalTx(
          tx,
          input.businessId,
          recipe.menuItemId,
          'activating this scheduled recipe version',
        );

        const activeRows = await tx.$queryRaw<VersionRow[]>(Prisma.sql`
          SELECT *
          FROM "RecipeCostingVersion"
          WHERE "businessId" = ${input.businessId}
            AND "recipeId" = ${input.recipeId}
            AND "scope" = 'BUSINESS'
            AND "id" <> ${input.versionId}
            AND "status" = 'APPROVED'
            AND "effectiveFromAt" IS NOT NULL
            AND "effectiveToAt" IS NULL
          ORDER BY "effectiveFromAt" DESC, "versionNo" DESC
          LIMIT 1
        `);
        const active = activeRows[0] ?? null;
        const boundary = current.scheduledEffectiveAt;
        if (
          active?.effectiveFromAt &&
          boundary.getTime() <= active.effectiveFromAt.getTime()
        ) {
          throw new ConflictException(
            'Scheduled effective time must be after the current active recipe version',
          );
        }

        const compatibilityDate =
          this.dateValue(current.scheduledEffectiveDate) ||
          this.dateValue(boundary);

        if (active) {
          await tx.$executeRaw(Prisma.sql`
            UPDATE "RecipeCostingVersion"
            SET "status" = 'RETIRED',
                "effectiveTo" = CAST(${compatibilityDate} AS date),
                "effectiveToAt" = ${boundary},
                "recordVersion" = "recordVersion" + 1,
                "updatedAt" = CURRENT_TIMESTAMP
            WHERE "id" = ${active.id}
              AND "businessId" = ${input.businessId}
              AND "scope" = 'BUSINESS'
              AND "status" = 'APPROVED'
              AND "effectiveFromAt" IS NOT NULL
              AND "effectiveToAt" IS NULL
          `);
        }

        const changed = await tx.$executeRaw(Prisma.sql`
          UPDATE "RecipeCostingVersion"
          SET "effectiveFrom" = CAST(${compatibilityDate} AS date),
              "effectiveFromAt" = ${boundary},
              "effectiveTo" = NULL,
              "effectiveToAt" = NULL,
              "activatedAt" = CURRENT_TIMESTAMP,
              "activatedByUserId" = ${input.actorUserId},
              "activationError" = NULL,
              "recordVersion" = "recordVersion" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${input.versionId}
            AND "businessId" = ${input.businessId}
            AND "scope" = 'BUSINESS'
            AND "status" = 'APPROVED'
            AND "effectiveFromAt" IS NULL
            AND "scheduledEffectiveAt" = ${boundary}
        `);
        if (changed !== 1) return false;

        await tx.$executeRaw(Prisma.sql`
          UPDATE "RecipeCostingRecipe"
          SET "status" = 'ACTIVE',
              "currentVersionNo" = ${current.versionNo},
              "recordVersion" = "recordVersion" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${recipe.id}
            AND "businessId" = ${input.businessId}
        `);

        await this.synchronizeLegacyProjection(
          tx,
          {
            businessId: input.businessId,
            actorUserId: input.actorUserId,
          },
          recipe,
          current,
          flat,
        );

        const calendar = await this.businessCalendarDateTx(
          tx,
          input.businessId,
        );
        await this.auditEvent(tx, {
          businessId: input.businessId,
          recipeId: recipe.id,
          versionId: current.id,
          action: 'VERSION_ACTIVATED',
          actorUserId: input.actorUserId,
          reason: this.clean(input.reason),
          metadata: {
            activationSource: input.source,
            scheduledEffectiveDate: compatibilityDate,
            scheduledEffectiveAt: boundary.toISOString(),
            effectiveFromAt: boundary.toISOString(),
            activationAttemptedAt: this.timestampValue(current.activationLastAttemptAt),
            activationSucceededAt: now.toISOString(),
            calendarTimezoneAtActivation: calendar.timezone,
            calendarSourceAtActivation: calendar.source,
            supersededVersionNo: active?.versionNo ?? null,
            attemptCount: current.activationAttemptCount,
          },
        });

        return true;
      });

      return activated;
    } catch (error) {
      await this.recordScheduledActivationFailure({
        businessId: input.businessId,
        recipeId: input.recipeId,
        versionId: input.versionId,
        actorUserId: input.actorUserId,
        source: input.source,
        error,
      });
      if (input.source === 'MANUAL_RETRY') throw error;
      this.logger.error(
        `Recipe scheduled activation failed for ${input.businessId}/${input.versionId}: ${this.activationErrorMessage(error)}`,
      );
      return false;
    }
  }

  private async reconcileDueScheduledVersions(
    source: 'STARTUP' | 'TIMER',
  ) {
    if (this.activationReconciliationRunning) return;
    this.activationReconciliationRunning = true;
    try {
      const candidates = await this.prisma.$queryRaw<Array<{
        businessId: string;
        recipeId: string;
        id: string;
        activationAttemptCount: number;
        activationLastAttemptAt: Date | null;
      }>>(Prisma.sql`
        SELECT
          "businessId",
          "recipeId",
          "id",
          "activationAttemptCount",
          "activationLastAttemptAt"
        FROM "RecipeCostingVersion"
        WHERE "status" = 'APPROVED'
          AND "effectiveFromAt" IS NULL
          AND "scheduledEffectiveAt" IS NOT NULL
          AND "scheduledEffectiveAt" <= CURRENT_TIMESTAMP
        ORDER BY "scheduledEffectiveAt" ASC, "createdAt" ASC
        LIMIT 25
      `);

      const now = Date.now();
      for (const candidate of candidates) {
        if (candidate.activationLastAttemptAt) {
          const nextAllowed =
            candidate.activationLastAttemptAt.getTime() +
            this.retryDelayMs(candidate.activationAttemptCount);
          if (now < nextAllowed) continue;
        }
        await this.activateScheduledVersionAuthority({
          businessId: candidate.businessId,
          recipeId: candidate.recipeId,
          versionId: candidate.id,
          actorUserId: null,
          reason: `Automatic activation reconciliation (${source.toLowerCase()})`,
          source: 'AUTOMATIC',
        });
      }
    } catch (error) {
      this.logger.error(
        `Recipe activation reconciliation ${source.toLowerCase()} failed: ${this.activationErrorMessage(error)}`,
      );
    } finally {
      this.activationReconciliationRunning = false;
    }
  }

  private async approveOutletVersion(
    actor: Actor,
    current: VersionRow,
    dto: RecipeCostingApproveDto,
    outletId: string,
    approvalPolicy: { approvalMode: string },
  ) {
    if (current.scope !== 'OUTLET' || !current.outletId || current.outletId !== outletId) {
      throw new ForbiddenException('This outlet Recipe version belongs to another outlet.');
    }
    const recipe = await this.ensureRecipeWritable(actor.businessId, current.recipeId);
    const destinationMenuItemId = current.destinationMenuItemId;
    if (!destinationMenuItemId) {
      throw new ConflictException('Outlet Recipe version has no destination Menu authority.');
    }
    await this.validateExchangeMenu(
      actor.businessId,
      outletId,
      destinationMenuItemId,
      true,
    );
    await this.assertVersionInventoryItemsAvailableInOutlet(
      actor.businessId,
      current.id,
      outletId,
    );
    await this.assertVersionSubRecipesAvailableInOutlet(
      actor.businessId,
      current.id,
      outletId,
    );

    const cost = await this.calculate(
      actor.businessId,
      current,
      undefined,
      { scope: 'OUTLET', outletId, strict: true },
    );
    const menuAuthorityUpdatedAt = String(
      (cost.costAuthority.menuAuthority as any)?.authorityUpdatedAt ?? '',
    );
    const provenance = {
      scope: 'OUTLET',
      outletId,
      sourceVersionId: current.sourceVersionId,
      sourceOutletId: current.sourceOutletId,
      exchangeDraftId: current.exchangeDraftId,
      destinationMenuItemId,
      outletProfileMode: current.outletProfileMode,
      ingredientMappings: (await this.ingredients(actor.businessId, current.id)).map((row) => ({
        componentId: row.id,
        sourceComponentId: row.sourceComponentId ?? null,
        sourceInventoryItemId: row.sourceInventoryItemId ?? null,
        destinationInventoryItemId: row.inventoryItemId ?? null,
        sourceSubRecipeId: row.sourceSubRecipeId ?? null,
        destinationSubRecipeId: row.subRecipeId ?? null,
        pinnedSubRecipeVersionId: row.subRecipeVersionId ?? null,
        mappingConversionFactor: this.decimal(row.mappingConversionFactor ?? 1).toString(),
        yieldPercent: this.decimal(row.yieldPercent ?? 100).toString(),
        recipeUnitId: row.unitId,
        quantity: this.decimal(row.quantity).toString(),
        wastePercent: this.decimal(row.wastePercent).toString(),
      })),
    };

    let approvedVersionNo = 0;
    let planResult: any = null;

    await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, recipe.id);
      await this.lockMenuItemLifecycleTx(tx, actor.businessId, destinationMenuItemId);

      const lockedRows = await tx.$queryRaw<VersionRow[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipe.id}
          AND "id" = ${current.id}
          AND "scope" = 'OUTLET'
          AND "outletId" = ${outletId}
        LIMIT 1
        FOR UPDATE
      `);
      const locked = lockedRows[0];
      if (!locked || locked.status !== 'SUBMITTED') {
        throw new ConflictException('Only submitted outlet drafts can be approved');
      }
      if (locked.recordVersion !== dto.expectedVersion) {
        throw new ConflictException('Working draft changed. Refresh and try again.');
      }

      const freshMenu = await tx.menuItemOutletAssignment.findFirst({
        where: {
          businessId: actor.businessId,
          outletId,
          menuItemId: destinationMenuItemId,
          isAvailable: true,
          menuItem: { isDeleted: false },
        },
        select: { id: true, updatedAt: true },
      });
      if (
        !freshMenu ||
        !menuAuthorityUpdatedAt ||
        freshMenu.updatedAt.toISOString() !== menuAuthorityUpdatedAt
      ) {
        throw new ConflictException(
          'Destination Menu authority changed during approval. Refresh costing and approve again.',
        );
      }

      const assignmentRows = await tx.$queryRaw<any[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingOutletAssignment"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipe.id}
          AND "outletId" = ${outletId}
          AND "isActive" = true
        LIMIT 1
        FOR UPDATE
      `);
      const assignment = assignmentRows[0];
      if (!assignment) {
        throw new ConflictException('Outlet Recipe assignment disappeared during approval.');
      }

      const plan = await this.activationPlanTx(tx, actor.businessId, dto);
      planResult = plan;

      const legacyVersionFloor =
        assignment.origin === 'LEGACY_RETAINED'
          ? Number(recipe.currentVersionNo ?? 0)
          : 0;
      const nextRows = await tx.$queryRaw<Array<{ versionNo: number }>>(Prisma.sql`
        SELECT (
          GREATEST(
            COALESCE(MAX(COALESCE("outletVersionNo","versionNo")), 0),
            ${legacyVersionFloor}
          )::int + 1
        ) AS "versionNo"
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipe.id}
          AND "scope" = 'OUTLET'
          AND "outletId" = ${outletId}
          AND "versionNo" > 0
      `);
      approvedVersionNo = Number(nextRows[0]?.versionNo ?? legacyVersionFloor + 1);

      const activeLocalRows = assignment.activeOutletVersionId
        ? await tx.$queryRaw<VersionRow[]>(Prisma.sql`
            SELECT *
            FROM "RecipeCostingVersion"
            WHERE "businessId" = ${actor.businessId}
              AND "id" = ${assignment.activeOutletVersionId}
              AND "scope" = 'OUTLET'
              AND "outletId" = ${outletId}
              AND "status" = 'APPROVED'
              AND "effectiveFromAt" IS NOT NULL
              AND "effectiveToAt" IS NULL
            LIMIT 1
          `)
        : [];
      const activeLocal = activeLocalRows[0] ?? null;
      if (
        activeLocal?.effectiveFromAt &&
        plan.scheduledAt.getTime() <= activeLocal.effectiveFromAt.getTime()
      ) {
        throw new BadRequestException(
          `Effective time must be after the active outlet version effective time (${activeLocal.effectiveFromAt.toISOString()})`,
        );
      }

      if (plan.mode !== 'NOW') {
        const scheduled = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "RecipeCostingVersion"
          WHERE "businessId" = ${actor.businessId}
            AND "recipeId" = ${recipe.id}
            AND "scope" = 'OUTLET'
            AND "outletId" = ${outletId}
            AND "id" <> ${current.id}
            AND "status" = 'APPROVED'
            AND "effectiveFromAt" IS NULL
            AND "scheduledEffectiveAt" IS NOT NULL
          LIMIT 1
        `);
        if (scheduled[0]) {
          throw new ConflictException('Another outlet Recipe version is already scheduled for activation.');
        }
      }

      if (plan.mode === 'NOW' && activeLocal) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "RecipeCostingVersion"
          SET "status" = 'RETIRED',
              "effectiveTo" = CAST(${plan.compatibilityDate} AS date),
              "effectiveToAt" = ${plan.scheduledAt},
              "recordVersion" = "recordVersion" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${activeLocal.id}
            AND "businessId" = ${actor.businessId}
            AND "scope" = 'OUTLET'
            AND "outletId" = ${outletId}
            AND "status" = 'APPROVED'
            AND "effectiveToAt" IS NULL
        `);
      }

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "versionNo" = ${approvedVersionNo},
            "outletVersionNo" = ${approvedVersionNo},
            "status" = 'APPROVED',
            "approvedAt" = CURRENT_TIMESTAMP,
            "approvedByUserId" = ${actor.userId},
            "decisionReason" = ${this.clean(dto.reason)},
            "scheduledEffectiveDate" = CAST(${plan.compatibilityDate} AS date),
            "scheduledEffectiveAt" = ${plan.scheduledAt},
            "effectiveFrom" = ${plan.mode === 'NOW' ? Prisma.sql`CAST(${plan.compatibilityDate} AS date)` : Prisma.sql`NULL`},
            "effectiveFromAt" = ${plan.mode === 'NOW' ? plan.scheduledAt : Prisma.sql`NULL`},
            "effectiveTo" = NULL,
            "effectiveToAt" = NULL,
            "activationAttemptCount" = 0,
            "activationLastAttemptAt" = NULL,
            "activationError" = NULL,
            "activatedAt" = ${plan.mode === 'NOW' ? Prisma.sql`CURRENT_TIMESTAMP` : Prisma.sql`NULL`},
            "activatedByUserId" = ${plan.mode === 'NOW' ? actor.userId : null},
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${current.id}
          AND "businessId" = ${actor.businessId}
          AND "scope" = 'OUTLET'
          AND "outletId" = ${outletId}
          AND "status" = 'SUBMITTED'
          AND "versionNo" = 0
          AND "recordVersion" = ${dto.expectedVersion}
      `);
      if (changed !== 1) throw new ConflictException('Working draft changed');

      if (plan.mode === 'NOW') {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "RecipeCostingOutletAssignment"
          SET "profileMode" = ${locked.outletProfileMode ?? 'OUTLET_VARIANT'}::"RecipeCostingOutletProfileMode",
              "outletMenuItemId" = ${destinationMenuItemId},
              "activeOutletVersionId" = ${current.id},
              "pinnedVersionId" = ${locked.outletProfileMode === 'PINNED_VERSION' ? locked.sourceVersionId : null},
              "sourceVersionId" = ${locked.sourceVersionId},
              "sourceOutletId" = ${locked.sourceOutletId},
              "recordVersion" = "recordVersion" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${assignment.id}
            AND "businessId" = ${actor.businessId}
            AND "outletId" = ${outletId}
        `);
      }

      const breakdownJson = this.json(cost.breakdown);
      const provenanceJson = this.json({
        ...provenance,
        outletVersionNo: approvedVersionNo,
      });
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "RecipeCostingSnapshot"
          ("id","businessId","scope","outletId","recipeId","recipeVersionId","menuItemId","ingredientCost",
           "adjustedBatchCost","outputUnitCost","portionCost","menuPrice","foodCostPercent","grossMarginAmount",
           "grossMarginPercent","sourceFingerprint","breakdown","provenance","calculatedByUserId","calculatedAt")
        VALUES
          (${randomUUID()}, ${actor.businessId}, 'OUTLET', ${outletId}, ${recipe.id}, ${current.id},
           ${destinationMenuItemId}, ${cost.ingredientCost}, ${cost.adjustedBatchCost}, ${cost.outputUnitCost},
           ${cost.portionCost}, ${cost.menuPrice}, ${cost.foodCostPercent}, ${cost.grossMarginAmount},
           ${cost.grossMarginPercent}, ${cost.sourceFingerprint}, ${breakdownJson}::jsonb,
           ${provenanceJson}::jsonb, ${actor.userId}, CURRENT_TIMESTAMP)
      `);

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: recipe.id,
        versionId: current.id,
        action: 'OUTLET_VERSION_APPROVED',
        actorUserId: actor.userId,
        reason: this.clean(dto.reason),
        metadata: {
          scope: 'OUTLET',
          outletId,
          outletVersionNo: approvedVersionNo,
          activationMode: plan.mode,
          requestedActivationMode: dto.activationMode,
          approvalMode: approvalPolicy.approvalMode,
          scheduledLocalDate: plan.localDate,
          scheduledLocalTime: plan.localTime,
          businessTimezone: plan.timezone,
          canonicalScheduledInstant: plan.scheduledAt.toISOString(),
          sourceVersionId: current.sourceVersionId,
          sourceOutletId: current.sourceOutletId,
          destinationMenuItemId,
          profileMode: locked.outletProfileMode,
          sourceFingerprint: cost.sourceFingerprint,
          sourceRecipeUntouched: true,
        },
      });
      if (plan.mode === 'NOW') {
        await this.auditEvent(tx, {
          businessId: actor.businessId,
          recipeId: recipe.id,
          versionId: current.id,
          action: 'OUTLET_VERSION_ACTIVATED',
          actorUserId: actor.userId,
          reason: this.clean(dto.reason),
          metadata: {
            outletId,
            outletVersionNo: approvedVersionNo,
            effectiveFromAt: plan.scheduledAt.toISOString(),
            supersededOutletVersionNo: activeLocal?.outletVersionNo ?? null,
          },
        });
      }
    });

    return {
      ...(await this.detail(actor.businessId, recipe.id, { outletId })),
      approvedOutletVersionNo: approvedVersionNo,
      activationPlan: planResult,
      authority: 'LANE_B_RC_MO_2_R2B_OUTLET_LOCAL_VERSION',
    };
  }

  async approveVersion(
    actor: Actor,
    versionId: string,
    dto: RecipeCostingApproveDto,
    outletId: string,
  ) {
    const current = await this.version(actor.businessId, versionId);
    if (current.status !== 'SUBMITTED') {
      throw new ConflictException('Only submitted working drafts can be approved');
    }
    if (current.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Working draft changed. Refresh and try again.');
    }
    await this.assertVersionSubRecipesAvailableInOutlet(
      actor.businessId,
      current.id,
      outletId,
    );

    const approvalPolicy = await this.approvalPolicy(actor.businessId);
    if (approvalPolicy.approvalMode === 'INDEPENDENT_APPROVAL') {
      const makerIds = new Set(
        [
          current.createdByUserId,
          current.lastEditedByUserId,
          current.submittedByUserId,
        ].filter((value): value is string => Boolean(value)),
      );
      if (makerIds.has(actor.userId)) {
        throw new ConflictException(
          'Independent approval policy: a user who created, last edited, or submitted this working draft cannot approve it',
        );
      }
    }

    if (current.scope === 'OUTLET') {
      return this.approveOutletVersion(
        actor,
        current,
        dto,
        outletId,
        approvalPolicy,
      );
    }

    const recipe = await this.ensureRecipeWritable(
      actor.businessId,
      current.recipeId,
    );
    const cost = await this.calculate(actor.businessId, current);
    const menuAuthorityUpdatedAt = String(
      (cost.costAuthority.menuAuthority as any)?.authorityUpdatedAt ?? '',
    );

    const outletAssignments = await this.prisma.$queryRaw<Array<{
      recipeAssignmentId: string;
      recipeAssignmentRecordVersion: number;
      recipeAssignmentUpdatedAt: Date;
      outletId: string;
      outletName: string;
      menuAssignmentId: string | null;
      isAvailable: boolean | null;
      showInPOS: boolean | null;
      priceOverride: Prisma.Decimal | null;
      menuRecordVersion: number | null;
      menuUpdatedAt: Date | null;
    }>>(Prisma.sql`
      SELECT
        rcoa."id" AS "recipeAssignmentId",
        rcoa."recordVersion" AS "recipeAssignmentRecordVersion",
        rcoa."updatedAt" AS "recipeAssignmentUpdatedAt",
        rcoa."outletId",
        o."name" AS "outletName",
        moa."id" AS "menuAssignmentId",
        moa."isAvailable",
        moa."showInPOS",
        moa."priceOverride",
        moa."recordVersion" AS "menuRecordVersion",
        moa."updatedAt" AS "menuUpdatedAt"
      FROM "RecipeCostingOutletAssignment" rcoa
      JOIN "Outlet" o
        ON o."id" = rcoa."outletId"
       AND o."businessId" = rcoa."businessId"
       AND o."status" = 'ACTIVE'
      LEFT JOIN "MenuItemOutletAssignment" moa
        ON moa."businessId" = rcoa."businessId"
       AND moa."menuItemId" = COALESCE(rcoa."outletMenuItemId", ${recipe.menuItemId})
       AND moa."outletId" = rcoa."outletId"
      WHERE rcoa."businessId" = ${actor.businessId}
        AND rcoa."recipeId" = ${recipe.id}
        AND rcoa."isActive" = true
        AND rcoa."profileMode" = 'FOLLOW_BUSINESS_STANDARD'
        AND rcoa."activeOutletVersionId" IS NULL
      ORDER BY o."name" ASC, rcoa."outletId" ASC
    `);

    const outletSnapshotCandidates: Array<{
      assignment: (typeof outletAssignments)[number];
      cost: any | null;
      skipCode: string | null;
      diagnostic: unknown;
    }> = [];
    for (const assignment of outletAssignments) {
      if (!assignment.menuAssignmentId) {
        outletSnapshotCandidates.push({
          assignment,
          cost: null,
          skipCode: 'OUTLET_MENU_UNASSIGNED',
          diagnostic: 'The linked Menu item is not assigned to this outlet',
        });
        continue;
      }
      if (!assignment.isAvailable) {
        outletSnapshotCandidates.push({
          assignment,
          cost: null,
          skipCode: 'OUTLET_MENU_UNAVAILABLE',
          diagnostic: 'Outlet Menu assignment is unavailable',
        });
        continue;
      }
      try {
        const outletCost = await this.calculate(
          actor.businessId,
          current,
          undefined,
          { scope: 'OUTLET', outletId: assignment.outletId, strict: false },
        );
        outletSnapshotCandidates.push({
          assignment,
          cost: outletCost.costAuthority.complete ? outletCost : null,
          skipCode: outletCost.costAuthority.complete
            ? null
            : 'OUTLET_COST_AUTHORITY_INCOMPLETE',
          diagnostic: outletCost.costAuthority.complete
            ? null
            : outletCost.costAuthority.diagnostics,
        });
      } catch (error) {
        outletSnapshotCandidates.push({
          assignment,
          cost: null,
          skipCode: 'OUTLET_COST_CALCULATION_BLOCKED',
          diagnostic:
            error instanceof Error ? error.message : 'Outlet cost calculation blocked',
        });
      }
    }

    await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, recipe.id);
      await this.lockMenuItemLifecycleTx(tx, actor.businessId, recipe.menuItemId);
      await this.assertLinkedMenuItemOperationalTx(
        tx,
        actor.businessId,
        recipe.menuItemId,
        'approving this working draft as a Recipe Version',
      );

      const currentMenuAuthority = await tx.menuItem.findFirst({
        where: {
          id: recipe.menuItemId,
          businessId: actor.businessId,
          isDeleted: false,
        },
        select: { updatedAt: true },
      });
      if (
        !currentMenuAuthority ||
        !menuAuthorityUpdatedAt ||
        currentMenuAuthority.updatedAt.toISOString() !== menuAuthorityUpdatedAt
      ) {
        throw new ConflictException(
          'Menu price or availability authority changed during approval. Refresh costing and approve again.',
        );
      }

      const lockedRows = await tx.$queryRaw<VersionRow[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipe.id}
          AND "id" = ${versionId}
          AND "scope" = 'BUSINESS'
        LIMIT 1
      `);
      const locked = lockedRows[0];
      if (!locked || locked.status !== 'SUBMITTED') {
        throw new ConflictException('Only submitted working drafts can be approved');
      }
      if (locked.recordVersion !== dto.expectedVersion) {
        throw new ConflictException('Working draft changed. Refresh and try again.');
      }

      const plan = await this.activationPlanTx(
        tx,
        actor.businessId,
        dto,
      );

      const nextApprovedVersionRows = await tx.$queryRaw<Array<{ versionNo: number }>>(Prisma.sql`
        SELECT COALESCE(MAX("versionNo"), 0)::int + 1 AS "versionNo"
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipe.id}
          AND "scope" = 'BUSINESS'
          AND "versionNo" > 0
      `);
      const approvedVersionNo = Number(nextApprovedVersionRows[0]?.versionNo ?? 1);

      const activeRows = await tx.$queryRaw<VersionRow[]>(Prisma.sql`
        SELECT *
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipe.id}
          AND "scope" = 'BUSINESS'
          AND "status" = 'APPROVED'
          AND "effectiveFromAt" IS NOT NULL
          AND "effectiveToAt" IS NULL
        ORDER BY "effectiveFromAt" DESC, "versionNo" DESC
        LIMIT 1
      `);
      const active = activeRows[0] ?? null;
      if (
        active?.effectiveFromAt &&
        plan.scheduledAt.getTime() <= active.effectiveFromAt.getTime()
      ) {
        throw new BadRequestException(
          `Effective time must be after the current version effective time (${active.effectiveFromAt.toISOString()})`,
        );
      }

      if (plan.mode !== 'NOW') {
        const scheduled = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          SELECT "id"
          FROM "RecipeCostingVersion"
          WHERE "businessId" = ${actor.businessId}
            AND "recipeId" = ${recipe.id}
            AND "scope" = 'BUSINESS'
            AND "id" <> ${versionId}
            AND "status" = 'APPROVED'
            AND "effectiveFromAt" IS NULL
            AND "scheduledEffectiveAt" IS NOT NULL
          LIMIT 1
        `);
        if (scheduled[0]) {
          throw new ConflictException(
            'Another approved recipe version is already scheduled for activation',
          );
        }
      }

      if (plan.mode === 'NOW' && active) {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "RecipeCostingVersion"
          SET "status" = 'RETIRED',
              "effectiveTo" = CAST(${plan.compatibilityDate} AS date),
              "effectiveToAt" = ${plan.scheduledAt},
              "recordVersion" = "recordVersion" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${active.id}
            AND "businessId" = ${actor.businessId}
            AND "status" = 'APPROVED'
            AND "effectiveFromAt" IS NOT NULL
            AND "effectiveToAt" IS NULL
        `);
      }

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "versionNo" = ${approvedVersionNo},
            "status" = 'APPROVED',
            "approvedAt" = CURRENT_TIMESTAMP,
            "approvedByUserId" = ${actor.userId},
            "decisionReason" = ${this.clean(dto.reason)},
            "scheduledEffectiveDate" = CAST(${plan.compatibilityDate} AS date),
            "scheduledEffectiveAt" = ${plan.scheduledAt},
            "effectiveFrom" = ${
              plan.mode === 'NOW'
                ? Prisma.sql`CAST(${plan.compatibilityDate} AS date)`
                : Prisma.sql`NULL`
            },
            "effectiveFromAt" = ${
              plan.mode === 'NOW'
                ? plan.scheduledAt
                : Prisma.sql`NULL`
            },
            "effectiveTo" = NULL,
            "effectiveToAt" = NULL,
            "activationAttemptCount" = 0,
            "activationLastAttemptAt" = NULL,
            "activationError" = NULL,
            "activatedAt" = ${
              plan.mode === 'NOW'
                ? Prisma.sql`CURRENT_TIMESTAMP`
                : Prisma.sql`NULL`
            },
            "activatedByUserId" = ${
              plan.mode === 'NOW' ? actor.userId : null
            },
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${versionId}
          AND "businessId" = ${actor.businessId}
          AND "scope" = 'BUSINESS'
          AND "status" = 'SUBMITTED'
          AND "versionNo" = 0
          AND "recordVersion" = ${dto.expectedVersion}
      `);
      if (changed !== 1) {
        throw new ConflictException('Working draft changed');
      }

      if (plan.mode === 'NOW') {
        await tx.$executeRaw(Prisma.sql`
          UPDATE "RecipeCostingRecipe"
          SET "status" = 'ACTIVE',
              "currentVersionNo" = ${approvedVersionNo},
              "recordVersion" = "recordVersion" + 1,
              "updatedAt" = CURRENT_TIMESTAMP
          WHERE "id" = ${recipe.id}
            AND "businessId" = ${actor.businessId}
        `);

        await this.synchronizeLegacyProjection(
          tx,
          {
            businessId: actor.businessId,
            actorUserId: actor.userId,
          },
          recipe,
          current,
          cost.flattened,
        );
      }

      const breakdownJson = this.json(cost.breakdown);
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "RecipeCostingSnapshot"
          ("id","businessId","scope","outletId","recipeId","recipeVersionId","menuItemId","ingredientCost",
           "adjustedBatchCost","outputUnitCost","portionCost","menuPrice",
           "foodCostPercent","grossMarginAmount","grossMarginPercent",
           "sourceFingerprint","breakdown","calculatedByUserId","calculatedAt")
        VALUES
          (${randomUUID()}, ${actor.businessId}, 'BUSINESS', NULL, ${recipe.id},
           ${versionId}, ${recipe.menuItemId}, ${cost.ingredientCost},
           ${cost.adjustedBatchCost}, ${cost.outputUnitCost}, ${cost.portionCost},
           ${cost.menuPrice}, ${cost.foodCostPercent}, ${cost.grossMarginAmount},
           ${cost.grossMarginPercent}, ${cost.sourceFingerprint},
           ${breakdownJson}::jsonb, ${actor.userId}, CURRENT_TIMESTAMP)
      `);
      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: recipe.id,
        versionId,
        action: 'COSTING_SNAPSHOT_CREATED',
        actorUserId: actor.userId,
        metadata: {
          scope: 'BUSINESS',
          outletId: null,
          menuItemId: recipe.menuItemId,
          sourceFingerprint: cost.sourceFingerprint,
        },
      });

      let outletSnapshotsCreated = 0;
      let outletSnapshotsSkipped = 0;
      for (const candidate of outletSnapshotCandidates) {
        const assignment = candidate.assignment;
        let outletCost = candidate.cost;
        let skipCode = candidate.skipCode;
        let diagnostic = candidate.diagnostic;

        if (outletCost) {
          const [freshRecipeAssignment, freshMenuAssignment] = await Promise.all([
            tx.recipeCostingOutletAssignment.findFirst({
              where: {
                id: assignment.recipeAssignmentId,
                businessId: actor.businessId,
                recipeId: recipe.id,
                outletId: assignment.outletId,
                isActive: true,
                recordVersion: assignment.recipeAssignmentRecordVersion,
                updatedAt: assignment.recipeAssignmentUpdatedAt,
              },
              select: { id: true },
            }),
            assignment.menuAssignmentId && assignment.menuRecordVersion !== null && assignment.menuUpdatedAt
              ? tx.menuItemOutletAssignment.findFirst({
                  where: {
                    id: assignment.menuAssignmentId,
                    businessId: actor.businessId,
                    menuItemId: recipe.menuItemId,
                    outletId: assignment.outletId,
                    recordVersion: assignment.menuRecordVersion,
                    isAvailable: true,
                    updatedAt: assignment.menuUpdatedAt,
                    outlet: { businessId: actor.businessId, status: 'ACTIVE' },
                  },
                  select: { id: true },
                })
              : Promise.resolve(null),
          ]);
          if (!freshRecipeAssignment) {
            outletCost = null;
            skipCode = 'OUTLET_RECIPE_AUTHORITY_CHANGED';
            diagnostic =
              'Outlet Recipe assignment changed after costing was prepared for approval';
          } else if (!freshMenuAssignment) {
            outletCost = null;
            skipCode = 'OUTLET_MENU_AUTHORITY_CHANGED';
            diagnostic =
              'Outlet Menu assignment changed after costing was prepared for approval';
          }
        }

        if (!outletCost) {
          outletSnapshotsSkipped += 1;
          await this.auditEvent(tx, {
            businessId: actor.businessId,
            recipeId: recipe.id,
            versionId,
            action: 'OUTLET_COST_SNAPSHOT_SKIPPED',
            actorUserId: actor.userId,
            metadata: {
              scope: 'OUTLET',
              outletId: assignment.outletId,
              outletName: assignment.outletName,
              menuItemId: recipe.menuItemId,
              recipeAssignmentId: assignment.recipeAssignmentId,
            menuAssignmentId: assignment.menuAssignmentId,
              code: skipCode,
              diagnostic,
            },
          });
          continue;
        }

        const outletBreakdown = this.json(outletCost.breakdown);
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "RecipeCostingSnapshot"
            ("id","businessId","scope","outletId","recipeId","recipeVersionId","menuItemId","ingredientCost",
             "adjustedBatchCost","outputUnitCost","portionCost","menuPrice",
             "foodCostPercent","grossMarginAmount","grossMarginPercent",
             "sourceFingerprint","breakdown","calculatedByUserId","calculatedAt")
          VALUES
            (${randomUUID()}, ${actor.businessId}, 'OUTLET', ${assignment.outletId},
             ${recipe.id}, ${versionId}, ${recipe.menuItemId},
             ${outletCost.ingredientCost}, ${outletCost.adjustedBatchCost},
             ${outletCost.outputUnitCost}, ${outletCost.portionCost},
             ${outletCost.menuPrice}, ${outletCost.foodCostPercent},
             ${outletCost.grossMarginAmount}, ${outletCost.grossMarginPercent},
             ${outletCost.sourceFingerprint}, ${outletBreakdown}::jsonb,
             ${actor.userId}, CURRENT_TIMESTAMP)
        `);
        outletSnapshotsCreated += 1;
        await this.auditEvent(tx, {
          businessId: actor.businessId,
          recipeId: recipe.id,
          versionId,
          action: 'COSTING_SNAPSHOT_CREATED',
          actorUserId: actor.userId,
          metadata: {
            scope: 'OUTLET',
            outletId: assignment.outletId,
            outletName: assignment.outletName,
            menuItemId: recipe.menuItemId,
            recipeAssignmentId: assignment.recipeAssignmentId,
            menuAssignmentId: assignment.menuAssignmentId,
            sourceFingerprint: outletCost.sourceFingerprint,
          },
        });
      }

      const scheduleMetadata = {
        versionNo: approvedVersionNo,
        activationMode: plan.mode,
        requestedActivationMode: dto.activationMode,
        approvalMode: approvalPolicy.approvalMode,
        scheduledLocalDate: plan.localDate,
        scheduledLocalTime: plan.localTime,
        businessTimezone: plan.timezone,
        businessDayCutoffTime: plan.cutoffTime,
        canonicalScheduledInstant: plan.scheduledAt.toISOString(),
        calendarSource: plan.source,
        portionCost: cost.portionCost.toString(),
        foodCostPercent: cost.foodCostPercent.toString(),
        sourceFingerprint: cost.sourceFingerprint,
        costScope: cost.costAuthority.scope.scope,
        costScopeLabel: cost.costAuthority.scope.label,
        costOutletId: cost.costAuthority.scope.outletId,
        costBasisTimestamp: cost.costAuthority.basisTimestamp,
        costSourceCounts: cost.costAuthority.sourceCounts,
        businessSnapshotCreated: true,
        outletSnapshotsCreated,
        outletSnapshotsSkipped,
      };

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: recipe.id,
        versionId,
        action: 'VERSION_APPROVED',
        actorUserId: actor.userId,
        reason: this.clean(dto.reason),
        metadata: scheduleMetadata,
      });

      if (plan.mode === 'NOW') {
        await this.auditEvent(tx, {
          businessId: actor.businessId,
          recipeId: recipe.id,
          versionId,
          action: 'VERSION_ACTIVATED',
          actorUserId: actor.userId,
          reason: this.clean(dto.reason),
          metadata: {
            activationSource: 'APPROVAL_EFFECTIVE_NOW',
            scheduledEffectiveAt: plan.scheduledAt.toISOString(),
            effectiveFromAt: plan.scheduledAt.toISOString(),
            activationSucceededAt: plan.scheduledAt.toISOString(),
            businessTimezone: plan.timezone,
            calendarSource: plan.source,
            supersededVersionNo: active?.versionNo ?? null,
          },
        });
      }
    });

    return this.detail(actor.businessId, recipe.id, { outletId });
  }

  async rejectVersion(
    actor: Actor,
    versionId: string,
    dto: RecipeCostingActionDto,
    outletId: string,
  ) {
    const current = await this.version(actor.businessId, versionId);
    if (current.status !== 'SUBMITTED') {
      throw new ConflictException('Only submitted working drafts can be returned');
    }
    if (current.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Working draft changed. Refresh and try again.');
    }
    if (!this.clean(dto.reason)) {
      throw new BadRequestException('Rejection reason is required');
    }

    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "status" = 'DRAFT',
            "decisionReason" = ${this.clean(dto.reason)},
            "submittedAt" = NULL,
            "submittedByUserId" = NULL,
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${versionId}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'SUBMITTED'
          AND "recordVersion" = ${dto.expectedVersion}
      `);
      if (changed !== 1) throw new ConflictException('Working draft changed');
      await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingIngredient"
        SET "subRecipeVersionId" = NULL,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "recipeVersionId" = ${versionId}
          AND "componentType" = 'SUB_RECIPE'
      `);
      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: current.recipeId,
        versionId,
        action: 'WORKING_DRAFT_REJECTED',
        actorUserId: actor.userId,
        reason: this.clean(dto.reason),
      });
    });

    return this.detail(actor.businessId, current.recipeId, { outletId });
  }

  async withdrawVersion(
    actor: Actor,
    versionId: string,
    dto: RecipeCostingActionDto,
    outletId: string,
  ) {
    const current = await this.version(actor.businessId, versionId);
    if (current.status !== 'SUBMITTED') {
      throw new ConflictException('Only submitted working drafts can be withdrawn');
    }
    if (current.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Working draft changed. Refresh and try again.');
    }
    if (!this.clean(dto.reason)) {
      throw new BadRequestException('Withdrawal reason is required');
    }

    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "status" = 'DRAFT',
            "decisionReason" = ${this.clean(dto.reason)},
            "submittedAt" = NULL,
            "submittedByUserId" = NULL,
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${versionId}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'SUBMITTED'
          AND "recordVersion" = ${dto.expectedVersion}
      `);
      if (changed !== 1) throw new ConflictException('Working draft changed');

      await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingIngredient"
        SET "subRecipeVersionId" = NULL,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "businessId" = ${actor.businessId}
          AND "recipeVersionId" = ${versionId}
          AND "componentType" = 'SUB_RECIPE'
      `);

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: current.recipeId,
        versionId,
        action: 'WORKING_DRAFT_WITHDRAWN',
        actorUserId: actor.userId,
        reason: this.clean(dto.reason),
      });
    });

    return this.detail(actor.businessId, current.recipeId, { outletId });
  }

  async cancelVersion(
    actor: Actor,
    versionId: string,
    dto: RecipeCostingActionDto,
    outletId: string,
  ) {
    const current = await this.version(actor.businessId, versionId);
    const recipe = await this.ensureRecipeWritable(actor.businessId, current.recipeId);
    if (current.status !== 'DRAFT' || current.versionNo !== 0) {
      throw new ConflictException('Only a working draft can be cancelled');
    }
    if (current.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Working draft changed. Refresh and try again.');
    }
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Cancellation reason is required');

    const outcome = await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, current.recipeId);

      const approvedCountRows = await tx.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS count
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${current.recipeId}
          AND "versionNo" > 0
      `);
      const approvedVersionCount = Number(approvedCountRows[0]?.count ?? 0);

      const ingredientCountRows = await tx.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
        SELECT COUNT(*)::bigint AS count
        FROM "RecipeCostingIngredient"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeVersionId" = ${versionId}
      `);
      const ingredientCount = Number(ingredientCountRows[0]?.count ?? 0);

      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: current.recipeId,
        versionId,
        action: 'WORKING_DRAFT_CANCELLED',
        actorUserId: actor.userId,
        reason,
        metadata: {
          workingDraftDiscarded: true,
          ingredientCount,
          approvedVersionCount,
          recipeMasterDiscarded: approvedVersionCount === 0,
          menuItemId: recipe.menuItemId,
          recipeCode: recipe.recipeCode,
        },
      });

      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "RecipeCostingSnapshot"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeVersionId" = ${versionId}
      `);
      await tx.$executeRaw(Prisma.sql`
        DELETE FROM "RecipeCostingIngredient"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeVersionId" = ${versionId}
      `);
      const deleted = await tx.$executeRaw(Prisma.sql`
        DELETE FROM "RecipeCostingVersion"
        WHERE "id" = ${versionId}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'DRAFT'
          AND "versionNo" = 0
          AND "recordVersion" = ${dto.expectedVersion}
      `);
      if (deleted !== 1) throw new ConflictException('Working draft changed');

      if (approvedVersionCount === 0) {
        await tx.inventoryRecipeIngredient.updateMany({
          where: { businessId: actor.businessId, menuItemId: recipe.menuItemId, isActive: true },
          data: { isActive: false },
        });
        const recipeDeleted = await tx.$executeRaw(Prisma.sql`
          DELETE FROM "RecipeCostingRecipe"
          WHERE "id" = ${current.recipeId}
            AND "businessId" = ${actor.businessId}
            AND "currentVersionNo" IS NULL
        `);
        if (recipeDeleted !== 1) {
          throw new ConflictException('Unreleased recipe changed while cancelling its working draft');
        }
      }

      return { approvedVersionCount };
    });

    if (outcome.approvedVersionCount === 0) {
      return {
        discarded: true,
        recipeId: current.recipeId,
        menuItemId: recipe.menuItemId,
        recipeCode: recipe.recipeCode,
      };
    }
    return this.detail(actor.businessId, current.recipeId, { outletId });
  }

  async cancelScheduledVersion(
    actor: Actor,
    versionId: string,
    dto: RecipeCostingActionDto,
    outletId: string,
  ) {
    const current = await this.version(actor.businessId, versionId);
    await this.ensureRecipeWritable(actor.businessId, current.recipeId);
    if (current.status !== 'APPROVED' || current.effectiveFromAt || !current.scheduledEffectiveAt) {
      throw new ConflictException('Only an approved scheduled version that has not become effective can be cancelled');
    }
    if (current.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Recipe version changed. Refresh and try again.');
    }
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Cancellation reason is required');

    await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, current.recipeId);
      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingVersion"
        SET "status" = 'CANCELLED',
            "cancelledAt" = CURRENT_TIMESTAMP,
            "cancelledByUserId" = ${actor.userId},
            "cancelReason" = ${reason},
            "decisionReason" = ${reason},
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${versionId}
          AND "businessId" = ${actor.businessId}
          AND "status" = 'APPROVED'
          AND "effectiveFromAt" IS NULL
          AND "scheduledEffectiveAt" IS NOT NULL
          AND "recordVersion" = ${dto.expectedVersion}
      `);
      if (changed !== 1) throw new ConflictException('Recipe version changed');
      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId: current.recipeId,
        versionId,
        action: 'VERSION_SCHEDULE_CANCELLED',
        actorUserId: actor.userId,
        reason,
        metadata: {
          scheduledEffectiveDate: this.dateValue(current.scheduledEffectiveDate),
          scheduledEffectiveAt: this.timestampValue(current.scheduledEffectiveAt),
          activationAttemptCount: current.activationAttemptCount,
          activationLastAttemptAt: this.timestampValue(current.activationLastAttemptAt),
          activationError: current.activationError,
          scheduleEvidenceRetained: true,
        },
      });
    });
    return this.detail(actor.businessId, current.recipeId, { outletId });
  }

  async activateScheduledVersion(
    actor: Actor,
    versionId: string,
    dto: RecipeCostingActivateDto,
    outletId: string,
  ) {
    const current = await this.version(actor.businessId, versionId);
    const recipe = await this.ensureRecipeWritable(
      actor.businessId,
      current.recipeId,
    );
    if (
      current.status !== 'APPROVED' ||
      current.effectiveFromAt ||
      !current.scheduledEffectiveAt
    ) {
      throw new ConflictException(
        'Only a scheduled approved version that has not become effective can be retried',
      );
    }
    if (current.recordVersion !== dto.expectedVersion) {
      throw new ConflictException(
        'Recipe version changed. Refresh and try again.',
      );
    }
    if (!current.activationError) {
      throw new ConflictException(
        'Scheduled activation is automatic. Manual retry is available only after an automatic activation failure.',
      );
    }
    if (current.scheduledEffectiveAt.getTime() > Date.now()) {
      throw new BadRequestException(
        `This version is scheduled for ${current.scheduledEffectiveAt.toISOString()} and is not due yet`,
      );
    }

    const activated = await this.activateScheduledVersionAuthority({
      businessId: actor.businessId,
      recipeId: recipe.id,
      versionId,
      actorUserId: actor.userId,
      reason: this.clean(dto.reason) ?? 'Governed manual activation retry',
      source: 'MANUAL_RETRY',
    });
    if (!activated) {
      throw new ConflictException(
        'The scheduled version is no longer eligible for activation. Refresh and review its current state.',
      );
    }
    return this.detail(actor.businessId, recipe.id, { outletId });
  }

  async archiveRecipe(
    actor: Actor,
    recipeId: string,
    dto: RecipeCostingRecipeActionDto,
    outletId: string,
  ) {
    const recipe = await this.recipe(actor.businessId, recipeId);
    if (recipe.status === 'ARCHIVED') return this.detail(actor.businessId, recipeId, { outletId });
    if (recipe.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Recipe changed. Refresh and try again.');
    }
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Archive reason is required');

    await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, recipeId);
      const blockers = await tx.$queryRaw<Array<{ id: string; status: string }>>(Prisma.sql`
        SELECT "id", "status"::text AS status
        FROM "RecipeCostingVersion"
        WHERE "businessId" = ${actor.businessId}
          AND "recipeId" = ${recipeId}
          AND (
            "status" IN ('DRAFT','SUBMITTED')
            OR ("status" = 'APPROVED' AND "effectiveFromAt" IS NULL AND "scheduledEffectiveAt" IS NOT NULL)
          )
        LIMIT 1
      `);
      if (blockers[0]) {
        throw new ConflictException('Finish or cancel the working/scheduled recipe version before archiving this recipe');
      }

      const dependentParents = await tx.$queryRaw<Array<{ recipeName: string; versionNo: number; versionStatus: string }>>(Prisma.sql`
        SELECT COALESCE(pmi."name", pr."name") AS "recipeName", pv."versionNo" AS "versionNo", pv."status"::text AS "versionStatus"
        FROM "RecipeCostingIngredient" i
        JOIN "RecipeCostingVersion" pv
          ON pv."id" = i."recipeVersionId"
         AND pv."businessId" = i."businessId"
        JOIN "RecipeCostingRecipe" pr
          ON pr."id" = pv."recipeId"
         AND pr."businessId" = pv."businessId"
        LEFT JOIN "MenuItem" pmi
          ON pmi."id" = pr."menuItemId"
         AND pmi."businessId" = pr."businessId"
         AND pmi."isDeleted" = false
        WHERE i."businessId" = ${actor.businessId}
          AND i."componentType" = 'SUB_RECIPE'
          AND i."subRecipeId" = ${recipeId}
          AND i."subRecipeVersionId" IS NOT NULL
          AND pr."status" <> 'ARCHIVED'
          AND (
            pv."status" = 'SUBMITTED'
            OR (
              pv."status" = 'APPROVED'
              AND (
                (pv."effectiveFromAt" IS NOT NULL AND pv."effectiveToAt" IS NULL AND pr."currentVersionNo" = pv."versionNo")
                OR (pv."effectiveFromAt" IS NULL AND pv."scheduledEffectiveAt" IS NOT NULL)
              )
            )
          )
        LIMIT 1
      `);
      if (dependentParents[0]) {
        const blocker = dependentParents[0];
        const blockerLabel = blocker.versionStatus === 'SUBMITTED'
          ? `${blocker.recipeName} (submitted working draft)`
          : `${blocker.recipeName} v${blocker.versionNo}`;
        throw new ConflictException(
          `This recipe is used by submitted, active, or scheduled recipe ${blockerLabel}. Supersede that dependency before archiving.`,
        );
      }

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingRecipe"
        SET "status" = 'ARCHIVED',
            "archivedAt" = CURRENT_TIMESTAMP,
            "archivedByUserId" = ${actor.userId},
            "archiveReason" = ${reason},
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${recipeId}
          AND "businessId" = ${actor.businessId}
          AND "recordVersion" = ${dto.expectedVersion}
          AND "status" <> 'ARCHIVED'
      `);
      if (changed !== 1) throw new ConflictException('Recipe changed');
      await tx.inventoryRecipeIngredient.updateMany({
        where: { businessId: actor.businessId, menuItemId: recipe.menuItemId, isActive: true },
        data: { isActive: false },
      });
      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId,
        action: 'RECIPE_ARCHIVED',
        actorUserId: actor.userId,
        reason,
      });
    });
    return this.detail(actor.businessId, recipeId, { outletId });
  }

  async restoreRecipe(
    actor: Actor,
    recipeId: string,
    dto: RecipeCostingRecipeActionDto,
    outletId: string,
  ) {
    const recipe = await this.recipe(actor.businessId, recipeId);
    if (recipe.status !== 'ARCHIVED') return this.detail(actor.businessId, recipeId, { outletId });
    if (recipe.recordVersion !== dto.expectedVersion) {
      throw new ConflictException('Recipe changed. Refresh and try again.');
    }
    const reason = this.clean(dto.reason);
    if (!reason) throw new BadRequestException('Restore reason is required');

    const currentRows = await this.prisma.$queryRaw<VersionRow[]>(Prisma.sql`
      SELECT * FROM "RecipeCostingVersion"
      WHERE "businessId" = ${actor.businessId}
        AND "recipeId" = ${recipeId}
        AND "status" = 'APPROVED'
        AND "effectiveFromAt" IS NOT NULL
        AND "effectiveToAt" IS NULL
      ORDER BY "effectiveFromAt" DESC, "versionNo" DESC
      LIMIT 1
    `);
    const current = currentRows[0] ?? null;
    const flat = current ? await this.flattenVersion(actor.businessId, current, new Set()) : null;

    await this.prisma.$transaction(async (tx) => {
      await this.lockRecipeTx(tx, actor.businessId, recipeId);
      await this.lockMenuItemLifecycleTx(tx, actor.businessId, recipe.menuItemId);
      await this.assertLinkedMenuItemOperationalTx(
        tx,
        actor.businessId,
        recipe.menuItemId,
        'restoring this Recipe master',
      );

      const changed = await tx.$executeRaw(Prisma.sql`
        UPDATE "RecipeCostingRecipe"
        SET "status" = ${current ? Prisma.sql`'ACTIVE'::"RecipeCostingRecipeStatus"` : Prisma.sql`'DRAFT'::"RecipeCostingRecipeStatus"`},
            "archivedAt" = NULL,
            "archivedByUserId" = NULL,
            "archiveReason" = NULL,
            "recordVersion" = "recordVersion" + 1,
            "updatedAt" = CURRENT_TIMESTAMP
        WHERE "id" = ${recipeId}
          AND "businessId" = ${actor.businessId}
          AND "recordVersion" = ${dto.expectedVersion}
          AND "status" = 'ARCHIVED'
      `);
      if (changed !== 1) throw new ConflictException('Recipe changed');
      if (current && flat) {
        await this.synchronizeLegacyProjection(tx, { businessId: actor.businessId, actorUserId: actor.userId }, recipe, current, flat);
      }
      await this.auditEvent(tx, {
        businessId: actor.businessId,
        recipeId,
        action: 'RECIPE_RESTORED',
        actorUserId: actor.userId,
        reason,
        metadata: { restoredCurrentVersionNo: current?.versionNo ?? null },
      });
    });
    return this.detail(actor.businessId, recipeId, { outletId });
  }

  async costHistory(
    businessId: string,
    recipeId: string,
    options: { scope: RecipeCostScope; outletId?: string | null },
  ) {
    const recipe = await this.recipe(businessId, recipeId);
    const scope = await this.resolveCostScope(
      businessId,
      options.scope,
      options.outletId ?? null,
    );
    if (scope.scope === 'OUTLET' && scope.outletId) {
      await this.assertRecipeOutletAuthority(businessId, recipeId, scope.outletId);
    }
    const legacyAssignment =
      scope.scope === 'OUTLET' && scope.outletId
        ? await this.prisma.recipeCostingOutletAssignment.findUnique({
            where: {
              businessId_recipeId_outletId: {
                businessId,
                recipeId,
                outletId: scope.outletId,
              },
            },
            select: { origin: true, isActive: true },
          })
        : null;
    const includeLegacyRetainedHistory =
      legacyAssignment?.isActive === true && legacyAssignment.origin === 'LEGACY_RETAINED';
    const rows = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        cs.*,
        outlet."name" AS "outletName",
        version."versionNo" AS "versionNo",
        version."outletVersionNo" AS "versionOutletVersionNo",
        version."effectiveFromAt" AS "versionEffectiveFromAt",
        version."scheduledEffectiveAt" AS "versionScheduledEffectiveAt"
      FROM "RecipeCostingSnapshot" cs
      LEFT JOIN "Outlet" outlet
        ON outlet."id" = cs."outletId"
       AND outlet."businessId" = cs."businessId"
      LEFT JOIN "RecipeCostingVersion" version
        ON version."id" = cs."recipeVersionId"
       AND version."businessId" = cs."businessId"
      WHERE cs."businessId" = ${businessId}
        AND cs."recipeId" = ${recipeId}
        AND (
          (
            cs."scope" = CAST(${scope.scope} AS "RecipeCostingSnapshotScope")
            AND (
              (${scope.outletId}::text IS NULL AND cs."outletId" IS NULL)
              OR cs."outletId" = ${scope.outletId}
            )
          )
          OR (
            ${includeLegacyRetainedHistory}
            AND cs."scope" = 'BUSINESS'
            AND cs."outletId" IS NULL
            AND version."versionNo" > 0
            AND version."versionNo" <= ${recipe.currentVersionNo ?? 0}
          )
        )
      ORDER BY cs."calculatedAt" DESC
      LIMIT 250
    `);

    const lineMap = (row: any) => {
      const breakdown =
        row?.breakdown && typeof row.breakdown === 'object'
          ? row.breakdown
          : {};
      const lines = Array.isArray((breakdown as any).lines)
        ? (breakdown as any).lines
        : [];
      return new Map<
        string,
        { name: string; totalCost: Prisma.Decimal | null; costSource: string | null }
      >(
        lines.map((line: any) => [
          String(line.inventoryItemId ?? ''),
          {
            name: String(line.inventoryItemName ?? line.inventoryItemId ?? ''),
            totalCost:
              line.totalCost === null || line.totalCost === undefined
                ? null
                : this.decimal(line.totalCost),
            costSource: line.costSource ?? null,
          },
        ]),
      );
    };

    return rows.map((row, index) => {
      const displayRow =
        includeLegacyRetainedHistory && row.scope === 'BUSINESS'
          ? {
              ...row,
              scope: 'OUTLET',
              outletId: scope.outletId ?? null,
              outletName: scope.outletName ?? null,
              versionOutletVersionNo: row.versionNo,
              legacyRetainedHistoryProjection: true,
            }
          : row;
      const previous = rows[index + 1] ?? null;
      const currentLines = lineMap(row);
      const previousLines = previous
        ? lineMap(previous)
        : new Map<
            string,
            { name: string; totalCost: Prisma.Decimal | null; costSource: string | null }
          >();
      const driverIds = new Set<string>([
        ...currentLines.keys(),
        ...previousLines.keys(),
      ]);
      const drivers = [...driverIds]
        .map((inventoryItemId) => {
          const current = currentLines.get(inventoryItemId);
          const older = previousLines.get(inventoryItemId);
          const currentCost = current?.totalCost ?? new Prisma.Decimal(0);
          const previousCost = older?.totalCost ?? new Prisma.Decimal(0);
          const delta = currentCost.minus(previousCost);
          return {
            inventoryItemId,
            inventoryItemName: current?.name ?? older?.name ?? inventoryItemId,
            currentTotalCost:
              current?.totalCost === null || current?.totalCost === undefined
                ? null
                : current.totalCost.toFixed(6),
            previousTotalCost:
              older?.totalCost === null || older?.totalCost === undefined
                ? null
                : older.totalCost.toFixed(6),
            delta: delta.toFixed(6),
            currentCostSource: current?.costSource ?? null,
            previousCostSource: older?.costSource ?? null,
            absoluteDelta: delta.abs(),
          };
        })
        .filter((driver) => driver.inventoryItemId)
        .sort((a, b) => b.absoluteDelta.comparedTo(a.absoluteDelta))
        .slice(0, 5)
        .map(({ absoluteDelta: _absoluteDelta, ...driver }) => driver);

      return {
        ...displayRow,
        scopeAuthority: {
          scope: displayRow.scope,
          outletId: displayRow.outletId ?? null,
          outletName: displayRow.outletName ?? null,
          label:
            displayRow.scope === 'OUTLET'
              ? `Restaurant · ${displayRow.outletName ?? displayRow.outletId}`
              : 'Business reference',
        },
        changeFromPrevious: previous
          ? {
              portionCostDelta: this.decimal(row.portionCost)
                .minus(this.decimal(previous.portionCost))
                .toFixed(6),
              foodCostPercentDelta: this.decimal(row.foodCostPercent)
                .minus(this.decimal(previous.foodCostPercent))
                .toFixed(4),
              grossMarginPercentDelta: this.decimal(row.grossMarginPercent)
                .minus(this.decimal(previous.grossMarginPercent))
                .toFixed(4),
            }
          : null,
        drivers,
      };
    });
  }

  async audit(
    businessId: string,
    options: { scope: RecipeCostScope; outletId?: string | null },
  ) {
    const scope = await this.resolveCostScope(
      businessId,
      options.scope,
      options.outletId ?? null,
    );

    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      WITH governed AS (
        SELECT
          event.*,
          version."scope"::text AS "versionScope",
          version."outletId" AS "versionOutletId",
          version."outletVersionNo" AS "versionOutletVersionNo",
          COALESCE(
            version."outletId",
            NULLIF(event."metadata"->>'authorityOutletId', ''),
            NULLIF(event."metadata"->>'outletId', ''),
            NULLIF(event."after"->>'outletId', ''),
            NULLIF(event."before"->>'outletId', ''),
            CASE
              WHEN legacy_owner."id" IS NOT NULL AND (
                (
                  version."scope" = 'BUSINESS'
                  AND version."versionNo" > 0
                  AND version."versionNo" <= legacy_recipe."currentVersionNo"
                )
                OR (
                  version."id" IS NULL
                  AND (event."metadata"->>'legacyInternalVersionNo') ~ '^[0-9]+$'
                  AND (event."metadata"->>'legacyInternalVersionNo')::int BETWEEN 1 AND legacy_recipe."currentVersionNo"
                )
              ) THEN legacy_owner."outletId"
              ELSE NULL
            END
          ) AS "resolvedOutletId",
          CASE
            WHEN COALESCE(
              version."outletId",
              NULLIF(event."metadata"->>'authorityOutletId', ''),
              NULLIF(event."metadata"->>'outletId', ''),
              NULLIF(event."after"->>'outletId', ''),
              NULLIF(event."before"->>'outletId', '')
            ) IS NOT NULL THEN 'OUTLET'
            WHEN legacy_owner."id" IS NOT NULL AND (
              (
                version."scope" = 'BUSINESS'
                AND version."versionNo" > 0
                AND version."versionNo" <= legacy_recipe."currentVersionNo"
              )
              OR (
                version."id" IS NULL
                AND (event."metadata"->>'legacyInternalVersionNo') ~ '^[0-9]+$'
                AND (event."metadata"->>'legacyInternalVersionNo')::int BETWEEN 1 AND legacy_recipe."currentVersionNo"
              )
            ) THEN 'OUTLET'
            WHEN version."scope" IS NOT NULL THEN version."scope"::text
            WHEN UPPER(COALESCE(event."metadata"->>'authorityScope', event."metadata"->>'scope', event."after"->>'scope', event."before"->>'scope', 'BUSINESS')) = 'OUTLET' THEN 'OUTLET'
            ELSE 'BUSINESS'
          END AS "resolvedScope",
          CASE
            WHEN legacy_owner."id" IS NOT NULL AND (
              (
                version."scope" = 'BUSINESS'
                AND version."versionNo" > 0
                AND version."versionNo" <= legacy_recipe."currentVersionNo"
              )
              OR (
                version."id" IS NULL
                AND (event."metadata"->>'legacyInternalVersionNo') ~ '^[0-9]+$'
                AND (event."metadata"->>'legacyInternalVersionNo')::int BETWEEN 1 AND legacy_recipe."currentVersionNo"
              )
            ) THEN true
            ELSE false
          END AS "legacyRetainedHistoryProjection"
        FROM "RecipeCostingAuditEvent" event
        LEFT JOIN "RecipeCostingVersion" version
          ON version."businessId" = event."businessId"
         AND version."id" = event."versionId"
        LEFT JOIN "RecipeCostingOutletAssignment" legacy_owner
          ON legacy_owner."businessId" = event."businessId"
         AND legacy_owner."recipeId" = event."recipeId"
         AND legacy_owner."outletId" = ${scope.outletId}
         AND legacy_owner."isActive" = true
         AND legacy_owner."origin" = 'LEGACY_RETAINED'
        LEFT JOIN "RecipeCostingRecipe" legacy_recipe
          ON legacy_recipe."businessId" = event."businessId"
         AND legacy_recipe."id" = event."recipeId"
        WHERE event."businessId" = ${businessId}
      )
      SELECT governed.*
      FROM governed
      WHERE (
        ${scope.scope}::text = 'OUTLET'
        AND governed."resolvedScope" = 'OUTLET'
        AND governed."resolvedOutletId" = ${scope.outletId}
      ) OR (
        ${scope.scope}::text = 'BUSINESS'
        AND governed."resolvedScope" = 'BUSINESS'
      )
      ORDER BY governed."createdAt" DESC
      LIMIT 500
    `);
  }

  private async nextAnalysisNo(
    tx: Prisma.TransactionClient,
    businessId: string,
    scopeKey: string,
  ) {
    const rows = await tx.$queryRaw<Array<{ allocated: number }>>(Prisma.sql`
      INSERT INTO "RecipeCostingSequence"
        ("id","businessId","documentType","scopeKey","nextNumber","createdAt","updatedAt")
      VALUES
        (${randomUUID()}, ${businessId}, 'COST_ANALYSIS', ${scopeKey}, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT ("businessId","documentType","scopeKey")
      DO UPDATE SET
        "nextNumber" = "RecipeCostingSequence"."nextNumber" + 1,
        "updatedAt" = CURRENT_TIMESTAMP
      RETURNING ("nextNumber" - 1) AS allocated
    `);
    const allocated = rows[0]?.allocated ?? 1;
    return `FBC-${scopeKey}-${String(allocated).padStart(6, '0')}`;
  }

  private analysisDate(value: string, label: string) {
    const normalized = String(value ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
      throw new BadRequestException(`${label} must be YYYY-MM-DD`);
    }
    const parsed = new Date(`${normalized}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${label} is invalid`);
    }
    return { normalized, parsed };
  }

  async runAnalysis(actor: Actor, dto: RunRecipeCostAnalysisDto) {
    const from = this.analysisDate(dto.dateFrom, 'dateFrom');
    const to = this.analysisDate(dto.dateTo, 'dateTo');
    if (from.parsed.getTime() > to.parsed.getTime()) {
      throw new BadRequestException('dateFrom cannot be after dateTo');
    }
    const rangeDays = Math.floor(
      (to.parsed.getTime() - from.parsed.getTime()) / 86400000,
    ) + 1;
    if (rangeDays > 366) {
      throw new BadRequestException('Cost analysis range cannot exceed 366 days');
    }

    const outletId = this.clean(dto.outletId);
    const menuItemId = this.clean(dto.menuItemId);

    if (outletId) {
      const outlet = await this.prisma.outlet.findFirst({
        where: { id: outletId, businessId: actor.businessId },
        select: { id: true },
      });
      if (!outlet) throw new BadRequestException('Outlet not found');
    }
    if (menuItemId) {
      const menuItem = await this.prisma.menuItem.findFirst({
        where: { id: menuItemId, businessId: actor.businessId, isDeleted: false },
        select: { id: true },
      });
      if (!menuItem) throw new BadRequestException('Menu item not found');
    }

    const outletSalesClause = outletId
      ? Prisma.sql`AND bd."outletId" = ${outletId}`
      : Prisma.sql``;
    const menuSalesClause = menuItemId
      ? Prisma.sql`AND tii."menuItemId" = ${menuItemId}`
      : Prisma.sql``;

    const sales = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        ti.id AS "invoiceId",
        ti."orderId" AS "orderId",
        ti."finalizedAt" AS "finalizedAt",
        bd."businessDate" AS "businessDate",
        bd."outletId" AS "outletId",
        tii.id AS "invoiceItemId",
        tii."orderItemId" AS "orderItemId",
        tii."menuItemId" AS "menuItemId",
        tii."itemName" AS "itemName",
        tii.quantity AS "quantity",
        (
          tii."taxableAmount" +
          tii."nonTaxableAmount" +
          tii."vatAmount"
        ) AS "netLineRevenue",
        (tii."taxableAmount" + tii."nonTaxableAmount") AS "exclusiveLineRevenue",
        tii."vatAmount" AS "lineVatAmount",
        mc."name" AS "categoryName",
        pd."name" AS "departmentName"
      FROM "TaxInvoice" ti
      JOIN "TaxInvoiceItem" tii
        ON tii."taxInvoiceId" = ti.id
      LEFT JOIN "BusinessDay" bd
        ON bd.id = ti."businessDayId"
      LEFT JOIN "MenuItem" mi
        ON mi.id = tii."menuItemId"
       AND mi."businessId" = ti."businessId"
      LEFT JOIN "MenuCategory" mc
        ON mc.id = mi."categoryId"
      LEFT JOIN "ProductionDepartment" pd
        ON pd.id = mi."departmentId"
      WHERE ti."businessId" = ${actor.businessId}
        AND ti.status = 'FINALIZED'
        AND bd."businessDate"::date >= CAST(${from.normalized} AS date)
        AND bd."businessDate"::date <= CAST(${to.normalized} AS date)
        ${outletSalesClause}
        ${menuSalesClause}
      ORDER BY ti."finalizedAt" ASC, tii.id ASC
    `);

    const menuCorrectionClause = menuItemId
      ? Prisma.sql`AND ci."menuItemId" = ${menuItemId}`
      : Prisma.sql``;
    const outletCorrectionClause = outletId
      ? Prisma.sql`AND bd."outletId" = ${outletId}`
      : Prisma.sql``;

    const credits = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        ci."menuItemId" AS "menuItemId",
        ci."itemName" AS "itemName",
        ci.quantity AS "quantity",
        (
          ci."taxableAmount" +
          ci."nonTaxableAmount" +
          ci."vatAmount"
        ) AS "amount",
        (ci."taxableAmount" + ci."nonTaxableAmount") AS "exclusiveAmount",
        ci."vatAmount" AS "vatAmount"
      FROM "CreditNote" cn
      JOIN "CreditNoteItem" ci
        ON ci."creditNoteId" = cn.id
      LEFT JOIN "BusinessDay" bd
        ON bd.id = cn."businessDayId"
      WHERE cn."businessId" = ${actor.businessId}
        AND cn.status = 'ISSUED'
        AND bd."businessDate"::date >= CAST(${from.normalized} AS date)
        AND bd."businessDate"::date <= CAST(${to.normalized} AS date)
        ${outletCorrectionClause}
        ${menuCorrectionClause}
    `);

    const returnMenuClause = menuItemId
      ? Prisma.sql`AND sri."menuItemId" = ${menuItemId}`
      : Prisma.sql``;
    const returns = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        sri."menuItemId" AS "menuItemId",
        sri."itemName" AS "itemName",
        sri.quantity AS "quantity",
        (
          sri."taxableAmount" +
          sri."nonTaxableAmount" +
          sri."vatAmount"
        ) AS "amount",
        (sri."taxableAmount" + sri."nonTaxableAmount") AS "exclusiveAmount",
        sri."vatAmount" AS "vatAmount",
        sri."returnToStock" AS "returnToStock"
      FROM "SalesReturn" sr
      JOIN "SalesReturnItem" sri
        ON sri."salesReturnId" = sr.id
      LEFT JOIN "BusinessDay" bd
        ON bd.id = sr."businessDayId"
      WHERE sr."businessId" = ${actor.businessId}
        AND sr.status = 'ISSUED'
        AND bd."businessDate"::date >= CAST(${from.normalized} AS date)
        AND bd."businessDate"::date <= CAST(${to.normalized} AS date)
        ${outletCorrectionClause}
        ${returnMenuClause}
    `);

    const actualMenuClause = menuItemId
      ? Prisma.sql`AND r."menuItemId" = ${menuItemId}`
      : Prisma.sql``;
    const actualOutletClause = outletId
      ? Prisma.sql`AND bd."outletId" = ${outletId}`
      : Prisma.sql``;

    const actualSales = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        ti.id AS "invoiceId",
        r."orderItemId" AS "orderItemId",
        r."menuItemId" AS "menuItemId",
        r."inventoryItemId" AS "inventoryItemId",
        ii."name" AS "inventoryItemName",
        iu."value" AS "stockUnit",
        r.quantity AS "theoreticalQuantity",
        m."unitCost" AS "actualUnitCost",
        (r.quantity * m."unitCost") AS "actualCost"
      FROM "TaxInvoice" ti
      JOIN "BusinessDay" bd
        ON bd.id = ti."businessDayId"
      JOIN "InventoryStockReservation" r
        ON r."businessId" = ti."businessId"
       AND r."orderId" = ti."orderId"
       AND r.status = 'CONSUMED'
      JOIN "InventoryStockMovement" m
        ON m.id = r."consumedMovementId"
       AND m."businessId" = r."businessId"
       AND m."movementKind" = 'CONSUMPTION'
      JOIN "InventoryItem" ii
        ON ii.id = r."inventoryItemId"
       AND ii."businessId" = r."businessId"
      LEFT JOIN "InventoryUnit" iu
        ON iu.id = m."stockUnitId"
      WHERE ti."businessId" = ${actor.businessId}
        AND ti.status = 'FINALIZED'
        AND bd."businessDate"::date >= CAST(${from.normalized} AS date)
        AND bd."businessDate"::date <= CAST(${to.normalized} AS date)
        AND NOT EXISTS (
          SELECT 1
          FROM "InventoryStockMovement" rm
          WHERE rm."reversalOfMovementId" = m.id
        )
        ${actualOutletClause}
        ${actualMenuClause}
    `);

    const lossOutletClause = outletId
      ? Prisma.sql`
          AND COALESCE(d."outletId", loc."outletId") = ${outletId}
        `
      : Prisma.sql``;

    const lossRows = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        m."itemId" AS "inventoryItemId",
        ii."name" AS "inventoryItemName",
        iu."value" AS "stockUnit",
        m."movementKind"::text AS "movementKind",
        m.quantity AS "quantity",
        m."unitCost" AS "unitCost",
        m."totalCost" AS "totalCost"
      FROM "InventoryStockMovement" m
      JOIN "InventoryItem" ii
        ON ii.id = m."itemId"
       AND ii."businessId" = m."businessId"
      LEFT JOIN "InventoryUnit" iu
        ON iu.id = m."stockUnitId"
      LEFT JOIN "InventoryLocation" loc
        ON loc.id = m."locationId"
      LEFT JOIN "InventoryStockDocumentLine" dl
        ON dl.id = m."documentLineId"
      LEFT JOIN "InventoryStockDocument" d
        ON d.id = dl."documentId"
      WHERE m."businessId" = ${actor.businessId}
        AND m."movementKind" IN (
          'WASTAGE',
          'ISSUE',
          'ADJUSTMENT_OUT',
          'STOCK_COUNT_VARIANCE_OUT'
        )
        AND COALESCE(d."documentDate", m."createdAt")::date
            >= CAST(${from.normalized} AS date)
        AND COALESCE(d."documentDate", m."createdAt")::date
            <= CAST(${to.normalized} AS date)
        AND NOT EXISTS (
          SELECT 1
          FROM "InventoryStockMovement" rm
          WHERE rm."reversalOfMovementId" = m.id
        )
        AND EXISTS (
          SELECT 1
          FROM "RecipeCostingIngredient" rci
          WHERE rci."businessId" = m."businessId"
            AND rci."inventoryItemId" = m."itemId"
        )
        ${lossOutletClause}
      ORDER BY m."createdAt" ASC
    `);

    const menuMap = new Map<string, any>();
    let invoiceCount = 0;
    const invoiceIds = new Set<string>();

    for (const row of sales) {
      invoiceIds.add(String(row.invoiceId));
      const key = row.menuItemId ? String(row.menuItemId) : `custom:${row.itemName}`;
      const current = menuMap.get(key) ?? {
        menuItemId: row.menuItemId ? String(row.menuItemId) : null,
        itemName: String(row.itemName ?? 'Unknown item'),
        categoryName: row.categoryName ? String(row.categoryName) : null,
        departmentName: row.departmentName ? String(row.departmentName) : null,
        grossSoldQuantity: new Prisma.Decimal(0),
grossSalesRevenue: new Prisma.Decimal(0), // VAT-inclusive receipts
        grossSalesExclusiveVat: new Prisma.Decimal(0),
        salesVatAmount: new Prisma.Decimal(0),
        creditNoteAmount: new Prisma.Decimal(0), // VAT-inclusive credit evidence
        creditNoteExclusiveVat: new Prisma.Decimal(0),
        creditNoteVatAmount: new Prisma.Decimal(0),
        salesReturnAmount: new Prisma.Decimal(0), // VAT-inclusive return evidence
        salesReturnExclusiveVat: new Prisma.Decimal(0),
        salesReturnVatAmount: new Prisma.Decimal(0),
        actualSalesCost: new Prisma.Decimal(0),
        standardPortionCost: null as Prisma.Decimal | null,
        standardFoodCostPercent: null as Prisma.Decimal | null,
        standardGrossMarginPercent: null as Prisma.Decimal | null,
        recipeId: null as string | null,
        recipeVersionId: null as string | null,
      };
      current.grossSoldQuantity = current.grossSoldQuantity.plus(
        this.decimal(row.quantity),
      );
      current.grossSalesRevenue = current.grossSalesRevenue.plus(
        this.decimal(row.netLineRevenue),
      );
      current.grossSalesExclusiveVat = current.grossSalesExclusiveVat.plus(
        this.decimal(row.exclusiveLineRevenue),
      );
      current.salesVatAmount = current.salesVatAmount.plus(
        this.decimal(row.lineVatAmount),
      );
      menuMap.set(key, current);
    }
    invoiceCount = invoiceIds.size;

    const applyCorrection = (
      rows: any[],
      field: 'creditNoteAmount' | 'salesReturnAmount',
    ) => {
      for (const row of rows) {
        const key = row.menuItemId ? String(row.menuItemId) : `custom:${row.itemName}`;
        const current = menuMap.get(key) ?? {
          menuItemId: row.menuItemId ? String(row.menuItemId) : null,
          itemName: String(row.itemName ?? 'Unknown item'),
          categoryName: null,
          departmentName: null,
          grossSoldQuantity: new Prisma.Decimal(0),
grossSalesRevenue: new Prisma.Decimal(0), // VAT-inclusive receipts
          grossSalesExclusiveVat: new Prisma.Decimal(0),
          salesVatAmount: new Prisma.Decimal(0),
          creditNoteAmount: new Prisma.Decimal(0), // VAT-inclusive credit evidence
          creditNoteExclusiveVat: new Prisma.Decimal(0),
          creditNoteVatAmount: new Prisma.Decimal(0),
          salesReturnAmount: new Prisma.Decimal(0), // VAT-inclusive return evidence
          salesReturnExclusiveVat: new Prisma.Decimal(0),
          salesReturnVatAmount: new Prisma.Decimal(0),
          actualSalesCost: new Prisma.Decimal(0),
          standardPortionCost: null as Prisma.Decimal | null,
          standardFoodCostPercent: null as Prisma.Decimal | null,
          standardGrossMarginPercent: null as Prisma.Decimal | null,
          recipeId: null as string | null,
          recipeVersionId: null as string | null,
        };
        current[field] = current[field].plus(this.decimal(row.amount));
        const exclusiveField = field === 'creditNoteAmount'
          ? 'creditNoteExclusiveVat'
          : 'salesReturnExclusiveVat';
        const vatField = field === 'creditNoteAmount'
          ? 'creditNoteVatAmount'
          : 'salesReturnVatAmount';
        current[exclusiveField] = current[exclusiveField].plus(
          this.decimal(row.exclusiveAmount),
        );
        current[vatField] = current[vatField].plus(
          this.decimal(row.vatAmount),
        );
        menuMap.set(key, current);
      }
    };
    applyCorrection(credits, 'creditNoteAmount');
    applyCorrection(returns, 'salesReturnAmount');

    const itemUsage = new Map<string, any>();
    for (const row of actualSales) {
      const menuKey = row.menuItemId ? String(row.menuItemId) : 'unknown';
      const menu = menuMap.get(menuKey);
      if (menu) {
        menu.actualSalesCost = menu.actualSalesCost.plus(
          this.decimal(row.actualCost),
        );
      }

      const itemKey = String(row.inventoryItemId);
      const usage = itemUsage.get(itemKey) ?? {
        inventoryItemId: itemKey,
        inventoryItemName: String(row.inventoryItemName ?? itemKey),
        stockUnit: String(row.stockUnit ?? ''),
        theoreticalSalesQuantity: new Prisma.Decimal(0),
        saleConsumptionCost: new Prisma.Decimal(0),
        wastageQuantity: new Prisma.Decimal(0),
        issueQuantity: new Prisma.Decimal(0),
        adjustmentOutQuantity: new Prisma.Decimal(0),
        stockCountShrinkQuantity: new Prisma.Decimal(0),
        lossCost: new Prisma.Decimal(0),
      };
      usage.theoreticalSalesQuantity = usage.theoreticalSalesQuantity.plus(
        this.decimal(row.theoreticalQuantity),
      );
      usage.saleConsumptionCost = usage.saleConsumptionCost.plus(
        this.decimal(row.actualCost),
      );
      itemUsage.set(itemKey, usage);
    }

    for (const row of lossRows) {
      const itemKey = String(row.inventoryItemId);
      const usage = itemUsage.get(itemKey) ?? {
        inventoryItemId: itemKey,
        inventoryItemName: String(row.inventoryItemName ?? itemKey),
        stockUnit: String(row.stockUnit ?? ''),
        theoreticalSalesQuantity: new Prisma.Decimal(0),
        saleConsumptionCost: new Prisma.Decimal(0),
        wastageQuantity: new Prisma.Decimal(0),
        issueQuantity: new Prisma.Decimal(0),
        adjustmentOutQuantity: new Prisma.Decimal(0),
        stockCountShrinkQuantity: new Prisma.Decimal(0),
        lossCost: new Prisma.Decimal(0),
      };
      const q = this.decimal(row.quantity).abs();
      if (row.movementKind === 'WASTAGE') {
        usage.wastageQuantity = usage.wastageQuantity.plus(q);
      } else if (row.movementKind === 'ISSUE') {
        usage.issueQuantity = usage.issueQuantity.plus(q);
      } else if (row.movementKind === 'ADJUSTMENT_OUT') {
        usage.adjustmentOutQuantity = usage.adjustmentOutQuantity.plus(q);
      } else if (row.movementKind === 'STOCK_COUNT_VARIANCE_OUT') {
        usage.stockCountShrinkQuantity = usage.stockCountShrinkQuantity.plus(q);
      }
      usage.lossCost = usage.lossCost.plus(this.decimal(row.totalCost).abs());
      itemUsage.set(itemKey, usage);
    }

    for (const current of menuMap.values()) {
      if (!current.menuItemId) continue;
      try {
        let recipeId: string;
        let version: VersionRow | null;

        if (outletId) {
          // An outlet may sell a mapped destination Menu item whose ID differs
          // from the recipe's business-standard Menu item. Resolve the active
          // outlet assignment first; never substitute a business version if
          // this outlet has no operational version.
          const assigned = await this.prisma.$queryRaw<Array<{ recipeId: string }>>(Prisma.sql`
            SELECT r."id" AS "recipeId"
            FROM "RecipeCostingOutletAssignment" rcoa
            JOIN "RecipeCostingRecipe" r
              ON r."businessId" = rcoa."businessId"
             AND r."id" = rcoa."recipeId"
            WHERE rcoa."businessId" = ${actor.businessId}
              AND rcoa."outletId" = ${outletId}
              AND rcoa."isActive" = true
              AND r."status" = 'ACTIVE'
              AND COALESCE(rcoa."outletMenuItemId", r."menuItemId") = ${current.menuItemId}
            ORDER BY rcoa."assignedAt" DESC, r."id" ASC
            LIMIT 2
          `);
          // Duplicate active assignments are ambiguous: mark this Menu line
          // uncovered rather than crediting an arbitrary recipe to its cost.
          if (assigned.length !== 1) continue;
          recipeId = assigned[0].recipeId;
          version = await this.operationalVersionForOutlet(
            actor.businessId,
            recipeId,
            outletId,
          );
        } else {
          // Keep the existing business-wide analysis definition unchanged.
          const recipes = await this.prisma.$queryRaw<RecipeRow[]>(Prisma.sql`
            SELECT *
            FROM "RecipeCostingRecipe"
            WHERE "businessId" = ${actor.businessId}
              AND "menuItemId" = ${current.menuItemId}
              AND "status" = 'ACTIVE'
            LIMIT 1
          `);
          if (!recipes[0]) continue;
          recipeId = recipes[0].id;
          version = await this.approvedVersionForRecipe(
            actor.businessId,
            recipeId,
          );
        }
        if (!version) continue;

        const standard = await this.calculate(
          actor.businessId,
          version,
          undefined,
          {
            scope: outletId ? 'OUTLET' : 'BUSINESS',
            outletId,
            strict: true,
          },
        );
        // Outlet variant versions can carry a destination Menu override.
        // Never assign a different Menu item's cost to this sold line.
        if (standard.menuItemId !== current.menuItemId) continue;
        current.recipeId = recipeId;
        current.recipeVersionId = version.id;
        current.standardPortionCost = standard.portionCost;
        current.standardFoodCostPercent = standard.foodCostPercent;
        current.standardGrossMarginPercent = standard.grossMarginPercent;
      } catch {
        // Analysis still completes and marks recipe coverage below.
      }
    }

    const menuLines = [...menuMap.values()]
      .map((row) => {
        // Management profitability excludes VAT. Retain invoice, credit,
        // and return amounts inclusive of VAT for an explicit receipt bridge.
        const netSales = row.grossSalesExclusiveVat
          .minus(row.creditNoteExclusiveVat)
          .minus(row.salesReturnExclusiveVat);
        const netSalesInclusiveVat = row.grossSalesRevenue
          .minus(row.creditNoteAmount)
          .minus(row.salesReturnAmount);
        const netVatAmount = row.salesVatAmount
          .minus(row.creditNoteVatAmount)
          .minus(row.salesReturnVatAmount);
        const actualGrossProfit = netSales.minus(row.actualSalesCost);
        const actualFoodCostPercent = netSales.gt(0)
          ? row.actualSalesCost.div(netSales).mul(100)
          : new Prisma.Decimal(0);
        const actualGrossMarginPercent = netSales.gt(0)
          ? actualGrossProfit.div(netSales).mul(100)
          : new Prisma.Decimal(0);
        const standardCostForSales = row.standardPortionCost
          ? row.standardPortionCost.mul(row.grossSoldQuantity)
          : null;
        // Analysis-standard ratios must use the same VAT-exclusive sales
        // basis as actual ratios. Cost-preview/snapshot ratios stay unchanged.
        const standardFoodCostPercent = standardCostForSales !== null && netSales.gt(0)
          ? standardCostForSales.div(netSales).mul(100)
          : null;
        const standardGrossMarginPercent = standardCostForSales !== null && netSales.gt(0)
          ? netSales.minus(standardCostForSales).div(netSales).mul(100)
          : null;
        const replacementCostVariance =
          standardCostForSales === null
            ? null
            : row.actualSalesCost.minus(standardCostForSales);
        return {
          menuItemId: row.menuItemId,
          itemName: row.itemName,
          categoryName: row.categoryName,
          departmentName: row.departmentName,
          recipeId: row.recipeId,
          recipeVersionId: row.recipeVersionId,
          grossSoldQuantity: row.grossSoldQuantity.toFixed(6),
          grossSalesRevenue: row.grossSalesRevenue.toFixed(2),
          grossSalesExclusiveVat: row.grossSalesExclusiveVat.toFixed(2),
          salesVatAmount: row.salesVatAmount.toFixed(2),
          creditNoteAmount: row.creditNoteAmount.toFixed(2),
          creditNoteExclusiveVat: row.creditNoteExclusiveVat.toFixed(2),
          creditNoteVatAmount: row.creditNoteVatAmount.toFixed(2),
          salesReturnAmount: row.salesReturnAmount.toFixed(2),
          salesReturnExclusiveVat: row.salesReturnExclusiveVat.toFixed(2),
          salesReturnVatAmount: row.salesReturnVatAmount.toFixed(2),
          netVatAmount: netVatAmount.toFixed(2),
          netSalesInclusiveVat: netSalesInclusiveVat.toFixed(2),
          netSales: netSales.toFixed(2),
          actualSalesCost: row.actualSalesCost.toFixed(6),
          actualFoodCostPercent: actualFoodCostPercent.toFixed(4),
          actualGrossProfit: actualGrossProfit.toFixed(6),
          actualGrossMarginPercent: actualGrossMarginPercent.toFixed(4),
          standardPortionCost:
            row.standardPortionCost?.toFixed(6) ?? null,
          standardFoodCostPercent:
            standardFoodCostPercent?.toFixed(4) ?? null,
          standardGrossMarginPercent:
            standardGrossMarginPercent?.toFixed(4) ?? null,
          standardCostForSales:
            standardCostForSales?.toFixed(6) ?? null,
          replacementCostVariance:
            replacementCostVariance?.toFixed(6) ?? null,
        };
      })
      .sort((a, b) => Number(b.netSales) - Number(a.netSales));

    const itemVarianceLines = [...itemUsage.values()]
      .map((row) => {
        const recordedLossQuantity = row.wastageQuantity
          .plus(row.issueQuantity)
          .plus(row.adjustmentOutQuantity)
          .plus(row.stockCountShrinkQuantity);
        const actualRecordedUsageQuantity =
          row.theoreticalSalesQuantity.plus(recordedLossQuantity);
        return {
          inventoryItemId: row.inventoryItemId,
          inventoryItemName: row.inventoryItemName,
          stockUnit: row.stockUnit,
          theoreticalSalesQuantity: row.theoreticalSalesQuantity.toFixed(6),
          wastageQuantity: row.wastageQuantity.toFixed(6),
          issueQuantity: row.issueQuantity.toFixed(6),
          adjustmentOutQuantity: row.adjustmentOutQuantity.toFixed(6),
          stockCountShrinkQuantity: row.stockCountShrinkQuantity.toFixed(6),
          recordedLossQuantity: recordedLossQuantity.toFixed(6),
          actualRecordedUsageQuantity:
            actualRecordedUsageQuantity.toFixed(6),
          usageVarianceQuantity: recordedLossQuantity.toFixed(6),
          saleConsumptionCost: row.saleConsumptionCost.toFixed(6),
          lossVarianceCost: row.lossCost.toFixed(6),
          actualRecordedCost: row.saleConsumptionCost
            .plus(row.lossCost)
            .toFixed(6),
        };
      })
      .sort((a, b) => Number(b.lossVarianceCost) - Number(a.lossVarianceCost));

    let grossSalesRevenue = new Prisma.Decimal(0);
    let grossSalesExclusiveVat = new Prisma.Decimal(0);
    let salesVatAmount = new Prisma.Decimal(0);
    let creditNoteAmount = new Prisma.Decimal(0);
    let creditNoteExclusiveVat = new Prisma.Decimal(0);
    let creditNoteVatAmount = new Prisma.Decimal(0);
    let salesReturnAmount = new Prisma.Decimal(0);
    let salesReturnExclusiveVat = new Prisma.Decimal(0);
    let salesReturnVatAmount = new Prisma.Decimal(0);
    let actualSalesCost = new Prisma.Decimal(0);
    let standardCostForSales = new Prisma.Decimal(0);
    let standardCoveredActualCost = new Prisma.Decimal(0);
    let standardCoveredRevenue = new Prisma.Decimal(0);

    for (const line of menuLines) {
      grossSalesRevenue = grossSalesRevenue.plus(line.grossSalesRevenue);
      grossSalesExclusiveVat = grossSalesExclusiveVat.plus(line.grossSalesExclusiveVat);
      salesVatAmount = salesVatAmount.plus(line.salesVatAmount);
      creditNoteAmount = creditNoteAmount.plus(line.creditNoteAmount);
      creditNoteExclusiveVat = creditNoteExclusiveVat.plus(line.creditNoteExclusiveVat);
      creditNoteVatAmount = creditNoteVatAmount.plus(line.creditNoteVatAmount);
      salesReturnAmount = salesReturnAmount.plus(line.salesReturnAmount);
      salesReturnExclusiveVat = salesReturnExclusiveVat.plus(line.salesReturnExclusiveVat);
      salesReturnVatAmount = salesReturnVatAmount.plus(line.salesReturnVatAmount);
      actualSalesCost = actualSalesCost.plus(line.actualSalesCost);
      if (line.standardCostForSales !== null) {
        standardCostForSales = standardCostForSales.plus(
          line.standardCostForSales,
        );
        standardCoveredActualCost = standardCoveredActualCost.plus(
          line.actualSalesCost,
        );
        standardCoveredRevenue = standardCoveredRevenue.plus(line.netSales);
      }
    }

    let lossVarianceCost = new Prisma.Decimal(0);
    for (const line of itemVarianceLines) {
      lossVarianceCost = lossVarianceCost.plus(line.lossVarianceCost);
    }

    const netSales = grossSalesExclusiveVat
      .minus(creditNoteExclusiveVat)
      .minus(salesReturnExclusiveVat);
    const netSalesInclusiveVat = grossSalesRevenue
      .minus(creditNoteAmount)
      .minus(salesReturnAmount);
    const netVatAmount = salesVatAmount
      .minus(creditNoteVatAmount)
      .minus(salesReturnVatAmount);
    const actualRecordedCost = actualSalesCost.plus(lossVarianceCost);
    const actualGrossProfit = netSales.minus(actualSalesCost);
    const actualFoodCostPercent = netSales.gt(0)
      ? actualSalesCost.div(netSales).mul(100)
      : new Prisma.Decimal(0);
    const actualGrossMarginPercent = netSales.gt(0)
      ? actualGrossProfit.div(netSales).mul(100)
      : new Prisma.Decimal(0);
    const operationalFoodCostPercent = netSales.gt(0)
      ? actualRecordedCost.div(netSales).mul(100)
      : new Prisma.Decimal(0);
    const replacementCostVariance = standardCoveredActualCost.minus(
      standardCostForSales,
    );
    const recipeCoveragePercent = netSales.gt(0)
      ? standardCoveredRevenue.div(netSales).mul(100)
      : new Prisma.Decimal(0);

    const result = {
      methodology: {
        revenueBasis: 'VAT_EXCLUSIVE_NET_SALES_V1',
        revenuePresentation:
          'Food-cost and gross-margin percentages use invoice taxable + non-taxable amounts less the equivalent credit/return amounts, excluding VAT. Net VAT and VAT-inclusive receipts are shown separately. Earlier immutable runs are not recalculated.',
        wasteAllowance:
          'Ingredient wastePercent is an additional raw-input allowance (quantity x [1 + percent/100]); preparationLossPercent is a yield loss (divide by [1 - percent/100]); configured outlet mapping yield divides by yieldPercent/100. No yield arithmetic changed in this release.',
        standardCost:
          'Current approved recipe valued at current replacement cost at analysis time.',
        theoreticalUsage:
          'Canonical POS InventoryStockReservation quantities created from the approved recipe projection.',
        actualSaleCost:
          'Canonical final-invoice InventoryStockMovement valuation allocated back to order-item reservations.',
        operationalVariance:
          'Recorded F&B wastage, stock issues, negative adjustments, and stock-count shrinkage in addition to theoretical sale usage.',
        revenueCorrections:
          'Issued credit notes and sales returns in the selected business-date range reduce realized revenue; they do not reverse ingredient usage unless Inventory has separate return evidence.',
      },
      filters: {
        dateFrom: from.normalized,
        dateTo: to.normalized,
        outletId,
        menuItemId,
      },
      summary: {
        invoiceCount,
        menuItemCount: menuLines.length,
        grossSalesRevenue: grossSalesRevenue.toFixed(2), // receipts incl. VAT
        grossSalesExclusiveVat: grossSalesExclusiveVat.toFixed(2),
        salesVatAmount: salesVatAmount.toFixed(2),
        creditNoteAmount: creditNoteAmount.toFixed(2), // corrections incl. VAT
        creditNoteExclusiveVat: creditNoteExclusiveVat.toFixed(2),
        creditNoteVatAmount: creditNoteVatAmount.toFixed(2),
        salesReturnAmount: salesReturnAmount.toFixed(2),
        salesReturnExclusiveVat: salesReturnExclusiveVat.toFixed(2),
        salesReturnVatAmount: salesReturnVatAmount.toFixed(2),
        netVatAmount: netVatAmount.toFixed(2),
        netSalesInclusiveVat: netSalesInclusiveVat.toFixed(2),
        netSales: netSales.toFixed(2),
        actualSalesCost: actualSalesCost.toFixed(6),
        lossVarianceCost: lossVarianceCost.toFixed(6),
        actualRecordedCost: actualRecordedCost.toFixed(6),
        standardCostForCoveredSales: standardCostForSales.toFixed(6),
        actualCostForCoveredSales: standardCoveredActualCost.toFixed(6),
        replacementCostVariance: replacementCostVariance.toFixed(6),
        actualFoodCostPercent: actualFoodCostPercent.toFixed(4),
        operationalFoodCostPercent: operationalFoodCostPercent.toFixed(4),
        actualGrossProfit: actualGrossProfit.toFixed(6),
        actualGrossMarginPercent: actualGrossMarginPercent.toFixed(4),
        recipeCoveragePercent: recipeCoveragePercent.toFixed(4),
      },
      menuLines,
      itemVarianceLines,
    };

    const sourceFingerprint = createHash('sha256')
      .update(
        this.json({
          businessId: actor.businessId,
          filters: result.filters,
          summary: result.summary,
          menuLines,
          itemVarianceLines,
        }),
      )
      .digest('hex');

    const persisted = await this.prisma.$transaction(async (tx) => {
      const scopeKey = from.normalized.slice(0, 7).replace('-', '');
      const analysisNo = await this.nextAnalysisNo(
        tx,
        actor.businessId,
        scopeKey,
      );
      const resultJson = this.json(result);
      const rows = (await tx.$queryRaw(Prisma.sql`
        INSERT INTO "RecipeCostingAnalysisRun"
          ("id","businessId","analysisNo","dateFrom","dateTo","outletId",
           "menuItemId","invoiceCount","menuItemCount","grossSalesRevenue",
           "creditNoteAmount","salesReturnAmount","netSales","standardCost",
           "actualSalesCost","replacementCostVariance","lossVarianceCost",
           "actualRecordedCost","foodCostPercent","operationalFoodCostPercent","grossProfit",
           "grossMarginPercent","recipeCoveragePercent","sourceFingerprint",
           "result","calculatedByUserId","calculatedAt","createdAt")
        VALUES
          (${randomUUID()}, ${actor.businessId}, ${analysisNo},
           CAST(${from.normalized} AS date), CAST(${to.normalized} AS date),
           ${outletId}, ${menuItemId}, ${invoiceCount}, ${menuLines.length},
           ${grossSalesRevenue}, ${creditNoteAmount}, ${salesReturnAmount},
           ${netSales}, ${standardCostForSales}, ${actualSalesCost},
           ${replacementCostVariance}, ${lossVarianceCost}, ${actualRecordedCost},
           ${actualFoodCostPercent}, ${operationalFoodCostPercent},
           ${actualGrossProfit}, ${actualGrossMarginPercent},
           ${recipeCoveragePercent}, ${sourceFingerprint},
           ${resultJson}::jsonb, ${actor.userId}, CURRENT_TIMESTAMP,
           CURRENT_TIMESTAMP)
        RETURNING *
      `)) as any[];
      await this.auditEvent(tx, {
        businessId: actor.businessId,
        action: 'FNB_COST_ANALYSIS_CREATED',
        actorUserId: actor.userId,
        metadata: {
          analysisNo,
          dateFrom: from.normalized,
          dateTo: to.normalized,
          outletId,
          menuItemId,
          sourceFingerprint,
        },
      });
      return rows[0];
    });

    return persisted;
  }

  async analysisRuns(businessId: string, outletId: string | null) {
    return this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT
        "id","analysisNo","dateFrom","dateTo","outletId","menuItemId",
        "invoiceCount","menuItemCount","grossSalesRevenue",
        "creditNoteAmount","salesReturnAmount","netSales","standardCost",
        "actualSalesCost","replacementCostVariance","lossVarianceCost","actualRecordedCost",
        "foodCostPercent","operationalFoodCostPercent","grossProfit",
        "grossMarginPercent","recipeCoveragePercent","sourceFingerprint",
        "calculatedByUserId","calculatedAt","createdAt",
        "result"->'methodology'->>'revenueBasis' AS "revenueBasis"
      FROM "RecipeCostingAnalysisRun"
      WHERE "businessId" = ${businessId}
        AND (
          (${outletId}::text IS NULL AND "outletId" IS NULL)
          OR "outletId" = ${outletId}
        )
      ORDER BY "calculatedAt" DESC
      LIMIT 250
    `);
  }

  async analysisRunsPage(businessId: string, outletId: string, page: number, pageSize: number) {
    const offset = (page - 1) * pageSize;
    if (!Number.isSafeInteger(offset)) {
      throw new BadRequestException('Analysis history page is out of range');
    }
    const [totalRows, rows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT COUNT(*)::int AS "total"
        FROM "RecipeCostingAnalysisRun"
        WHERE "businessId" = ${businessId} AND "outletId" = ${outletId}
      `),
      this.prisma.$queryRaw<any[]>(Prisma.sql`
        SELECT
          "id","analysisNo","dateFrom","dateTo","outletId","menuItemId",
          "invoiceCount","menuItemCount","grossSalesRevenue",
          "creditNoteAmount","salesReturnAmount","netSales","standardCost",
          "actualSalesCost","replacementCostVariance","lossVarianceCost","actualRecordedCost",
          "foodCostPercent","operationalFoodCostPercent","grossProfit",
          "grossMarginPercent","recipeCoveragePercent","sourceFingerprint",
          "calculatedByUserId","calculatedAt","createdAt",
          "result"->'methodology'->>'revenueBasis' AS "revenueBasis"
        FROM "RecipeCostingAnalysisRun"
        WHERE "businessId" = ${businessId} AND "outletId" = ${outletId}
        ORDER BY "calculatedAt" DESC, "id" DESC
        LIMIT ${pageSize} OFFSET ${offset}
      `),
    ]);
    return { rows, total: Number(totalRows[0]?.total ?? 0), page, pageSize };
  }

  async analysisRun(
    businessId: string,
    id: string,
    authorizedOutletId: string | null,
  ) {
    const rows = await this.prisma.$queryRaw<any[]>(Prisma.sql`
      SELECT *
      FROM "RecipeCostingAnalysisRun"
      WHERE "businessId" = ${businessId}
        AND "id" = ${id}
      LIMIT 1
    `);
    if (!rows[0]) throw new NotFoundException('F&B cost analysis not found');
    if (
      rows[0].outletId &&
      String(rows[0].outletId) !== this.clean(authorizedOutletId)
    ) {
      throw new ForbiddenException(
        'F&B cost analysis belongs to a different outlet work context',
      );
    }
    return rows[0];
  }

}
