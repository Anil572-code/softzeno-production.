import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BusinessDayStatus, OrderItemStatus, OrderStatus, PlatformModuleKey, Prisma, ProductionTicketStatus } from '@prisma/client';
import { randomUUID } from 'crypto';

import { PrismaService } from '../../../database/prisma/prisma.service';
import { floorDeleteEligibility, parseDraftDiscard, designOnlyDraft, designOnlyLayout, knownFloorForeignKeys, type FloorForeignKey } from '../collaboration/floor-delete-policy';
import { legacyDesignWriteEligibility } from '../collaboration/legacy-design-write-guard';
import { CreateTableAreaDto } from '../dto/areas/create-table-area.dto';
import { UpdateTableAreaDto } from '../dto/areas/update-table-area.dto';
import { CreateTableReservationDto } from '../dto/create-table-reservation.dto';
import { CreateTableDto } from '../dto/create-table.dto';
import { CreateFloorObjectDto } from '../dto/floor-objects/create-floor-object.dto';
import { UpdateFloorObjectDto } from '../dto/floor-objects/update-floor-object.dto';
import { UpdateFloorLayoutDto } from '../dto/floor-layouts/update-floor-layout.dto';
import { UpdateTableDto } from '../dto/update-table.dto';
import { TableReservationsService } from './table-reservations.service';
import {
  CreateLayoutTablesDto,
  DeleteLayoutTablesDto,
  FloorLifecycleRevisionDto,
} from '../dto/layout-table-lifecycle.dto';

type SoftzenoTableStatus = 'FREE' | 'OCCUPIED' | 'RESERVED' | 'BILLED';
type SoftzenoWorkspaceStatus = SoftzenoTableStatus | 'DRAFT' | 'SETTLED';

// E4-R15: read-only fulfillment projection for the existing scoped live status query.
// Keep physical status and commercial state independent of service delivery.
type LiveServiceOrder = {
  id: string; tableId: string | null; businessDayId: string | null; orderOrigin: string; status: string;
  isHeld: boolean; items: Array<{ id: string; status: string; quantity: number }>;
  productionTickets: Array<{ status: string; items: Array<{
    id: string; orderItemId: string; status: string; quantity: number;
  }> }>;
};
type LiveServiceEvent = { orderId: string; action: string; metadata: unknown };
const LIVE_SERVICE_ACTIONS = ['TABLE_ITEM_SERVED', 'TABLE_ITEM_SERVICE_REVERSED', 'TABLE_ITEM_SERVICE_CANCELLED'];

function isLiveServiceOrder(order: LiveServiceOrder): boolean {
  if (order.orderOrigin !== 'POS' || !order.tableId) return false;
  if (order.status === 'BILLED' || order.status === 'SETTLED') return true;
  return (order.status === 'SENT_TO_KITCHEN' || (order.status === 'OPEN' && order.isHeld)) &&
    order.items.some((item) => item.status !== 'CANCELLED' && item.quantity > 0);
}

export function deriveLiveServicePending(orders: LiveServiceOrder[], events: LiveServiceEvent[], queueDayId: string | undefined): Map<string, number> {
  const result = new Map<string, number>();
  const queuePendingByTable = new Map<string, number>();
  const countsByOrder = new Map<string, Map<string, number>>();
  for (const event of events) {
    if (!LIVE_SERVICE_ACTIONS.includes(event.action) || !event.metadata || typeof event.metadata !== 'object' || Array.isArray(event.metadata)) continue;
    const data = event.metadata as Record<string, unknown>;
    const id = data.productionTicketItemId;
    const quantity = data.quantity;
    if (typeof id !== 'string' || typeof quantity !== 'number' || !Number.isSafeInteger(quantity) || quantity <= 0) continue;
    const counts = countsByOrder.get(event.orderId) ?? new Map<string, number>();
    counts.set(id, (counts.get(id) ?? 0) + (event.action === LIVE_SERVICE_ACTIONS[0] ? quantity : -quantity));
    countsByOrder.set(event.orderId, counts);
  }
  for (const order of orders) {
    if (order.orderOrigin !== 'POS' || !order.tableId || ['COMPLETED', 'CANCELLED'].includes(order.status)) continue;
    let queuePending = 0;
    const placedIds = new Set<string>();
    const servedByItem = new Map<string, number>();
    const remainingByItem = new Map(order.items.filter((item) => item.status !== 'CANCELLED').map((item) => [item.id, Math.max(0, item.quantity)]));
    for (const ticket of order.productionTickets) {
      for (const line of ticket.items) {
        // POS treats a ticket reference as placed evidence, even for legacy PENDING items.
        placedIds.add(line.orderItemId);
        if (!queueDayId || order.businessDayId !== queueDayId || ticket.status === 'CANCELLED' || line.status !== 'COMPLETED') continue;
        const remaining = remainingByItem.get(line.orderItemId) ?? 0;
        const active = Math.min(Math.max(0, line.quantity), remaining);
        remainingByItem.set(line.orderItemId, remaining - active);
        const served = Math.min(active, Math.max(0, countsByOrder.get(order.id)?.get(line.id) ?? 0));
        servedByItem.set(line.orderItemId, (servedByItem.get(line.orderItemId) ?? 0) + served);
        queuePending += active - served;
      }
    }
    queuePendingByTable.set(order.tableId, (queuePendingByTable.get(order.tableId) ?? 0) + queuePending);
    if (!isLiveServiceOrder(order)) continue;
    let pending = 0;
    for (const item of order.items) {
      if (item.status === 'CANCELLED' || (item.status === 'PENDING' && !placedIds.has(item.id))) continue;
      pending += Math.max(0, item.quantity - (servedByItem.get(item.id) ?? 0));
    }
    result.set(order.tableId, (result.get(order.tableId) ?? 0) + pending);
  }
  // POS uses the active service queue as a floor, not an additive count.
  for (const [tableId, pending] of queuePendingByTable) {
    if (pending > 0) result.set(tableId, Math.max(result.get(tableId) ?? 0, pending));
  }
  return result;
}

export function resolveLiveOperationalStatus(status: SoftzenoTableStatus, workspaceStatus: SoftzenoWorkspaceStatus, pendingQuantity: number, hasOperationalOrder: boolean) {
  if (pendingQuantity > 0) return 'TO_SERVE';
  if (workspaceStatus === 'SETTLED') return 'SETTLED';
  if (workspaceStatus === 'DRAFT' && !hasOperationalOrder) return status === 'RESERVED' ? 'RESERVED' : 'FREE';
  if (hasOperationalOrder || status === 'OCCUPIED' || status === 'BILLED') return 'OCCUPIED';
  return status;
}

type FloorObject = {
  id: string;
  type: string;
  label?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  zIndex: number;
  locked: boolean;
  appearance?: unknown;
  style?: unknown;
  metadata?: unknown;
  createdAt?: string;
  updatedAt?: string;
};

type FloorLayoutCanvas = {
  width: number;
  height: number;
  gridSize: number;
  background: string;
  canvasSize?: string;
  style?: unknown;
};

type FloorZone = {
  id: string;
  name: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  zIndex: number;
  locked: boolean;
  color: string;
  floorStyle: string;
  floorPattern?: string;
  patternIntensity?: number;
  patternScale?: string;
  patternDirection?: number;
  patternColor?: string;
  patternAccentColor?: string;
  patternDensity?: number;
  patternStrokeWidth?: number;
  materialPrimaryColor?: string;
  materialSecondaryColor?: string;
  floorTone?: string;
  floorBrightness?: number;
  floorContrast?: number;
  labelVisible: boolean;
  borderStyle?: string;
  borderWidth?: number;
  borderColor?: string;
  cornerRadius?: number;
  shapeStyle?: string;
  cornerMode?: string;
  cornerTopLeft?: number;
  cornerTopRight?: number;
  cornerBottomRight?: number;
  cornerBottomLeft?: number;
  softShadow?: boolean;
  zonePreset?: string;
  customColor?: string;
  labelSize?: number;
  labelPosition?: string;
  labelRotation?: number;
  style?: unknown;
  metadata?: unknown;
};

type TableVisualConfig = {
  tableId: string;
  material: string;
  visualStyle?: unknown;
  chairStyle: string;
  chairVisible?: boolean;
  chairLayout?: string;
  chairMaterial?: string;
  chairCustomColor?: string;
  chairSize?: number;
  chairOffset?: number;
  chairTurn?: string;
  seatingMode?: string;
  seatingDesign?: string;
  seatingModel?: string;
  sideSeating?: Record<string, unknown>;
  edgeStyle?: string;
  surfacePattern?: string;
  grainIntensity?: number;
  labelSize: number;
  showSeats: boolean;
  labelVisible: boolean;
  statusStyle: string;
  customColor?: string;
  style?: unknown;
  metadata?: unknown;
  zIndex: number;
  locked: boolean;
};

type SoftzenoFloorLayoutV1 = {
  version: 1;
  canvas: FloorLayoutCanvas;
  zones: FloorZone[];
  tableVisuals: TableVisualConfig[];
  tables: TableVisualConfig[];
  objects: FloorObject[];
  layoutObjects?: unknown[];
  metadata?: unknown;
};


type MultiFloorViewportMode = 'FIT' | 'CUSTOM';

type MultiFloorViewSection = {
  id: string;
  floorAreaId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  viewportMode: MultiFloorViewportMode;
  viewportZoom: number;
  viewportX: number;
  viewportY: number;
};

type MultiFloorViewConfig = {
  enabled: boolean;
  version: number;
  sections: MultiFloorViewSection[];
  updatedAt: string | null;
  updatedByUserId: string | null;
  updatedByName: string | null;
};
@Injectable()
export class TablesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tableReservationsService: TableReservationsService,
  ) {}

  private async acquireTableOperationalLock(
    tx: Prisma.TransactionClient,
    businessId: string,
    tableId: string,
  ) {
    const lockKey = `table-operational:lifecycle:${businessId}:${tableId}`;

    await tx.$queryRaw<Array<{ acquired: number }>>(Prisma.sql`
      WITH advisory_lock AS (
        SELECT pg_advisory_xact_lock(hashtext(${lockKey}))
      )
      SELECT 1::int AS "acquired"
      FROM advisory_lock
    `);
  }

  private tableSelect() {
    return {
      id: true,
      businessId: true,
      outletId: true,
      areaId: true,
      name: true,
      capacity: true,
      seats: true,
      status: true,
      shape: true,
      x: true,
      y: true,
      width: true,
      height: true,
      rotation: true,
      opacity: true,
      createdAt: true,
      updatedAt: true,
      area: {
        select: {
          id: true,
          outletId: true,
          name: true,
        },
      },
    } satisfies Prisma.RestaurantTableSelect;
  }

  private normalizeStatus(status?: string | null): SoftzenoTableStatus {
    const value = String(status || '').trim().toUpperCase();

    if (value === 'OCCUPIED') return 'OCCUPIED';
    if (value === 'RESERVED') return 'RESERVED';
    if (value === 'BILLED') return 'BILLED';

    return 'FREE';
  }

  private displayStatus(status: SoftzenoTableStatus) {
    switch (status) {
      case 'OCCUPIED':
        return 'Occupied';
      case 'RESERVED':
        return 'Reserved';
      case 'BILLED':
        return 'Billed';
      case 'FREE':
      default:
        return 'Free';
    }
  }

  private decimalToNumber(value: unknown): number {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return value;
    if (typeof value === 'string') return Number(value) || 0;

    const decimalLike = value as { toNumber?: () => number; toString?: () => string };
    if (typeof decimalLike.toNumber === 'function') return decimalLike.toNumber();
    if (typeof decimalLike.toString === 'function') return Number(decimalLike.toString()) || 0;

    return 0;
  }

  private isJsonObject(value: Prisma.JsonValue): value is Prisma.JsonObject {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

private jsonString(value: Prisma.JsonValue | undefined, fallback?: string): string | undefined {
  if (value === undefined || value === null) return fallback;
  return String(value);
}

private jsonNumber(value: Prisma.JsonValue | undefined, fallback: number): number {
  if (value === undefined || value === null) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

private jsonBoolean(value: Prisma.JsonValue | undefined, fallback: boolean): boolean {
  if (value === undefined || value === null) return fallback;
  return Boolean(value);
}

private objectsFromJson(value: Prisma.JsonValue | null | undefined): FloorObject[] {
  if (!Array.isArray(value)) return [];

  return value
    .map((item, index) => this.normalizeFloorObject(item, index))
    .filter((item): item is FloorObject => Boolean(item));
}


  private asJsonObject(value: unknown): Prisma.JsonObject | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== 'object' || Array.isArray(value)) return null;
    return value as Prisma.JsonObject;
  }

  private jsonArray(value: unknown): Prisma.JsonValue[] {
    return Array.isArray(value) ? (value as Prisma.JsonValue[]) : [];
  }

  private sanitizeNumber(value: unknown, fallback: number, options?: { min?: number; max?: number }): number {
    const parsed = Number(value);
    const number = Number.isFinite(parsed) ? parsed : fallback;
    const min = options?.min ?? Number.NEGATIVE_INFINITY;
    const max = options?.max ?? Number.POSITIVE_INFINITY;
    return Math.min(max, Math.max(min, number));
  }

  private sanitizeString(value: unknown, fallback: string, maxLength = 120): string {
    const raw = value === undefined || value === null ? fallback : String(value);
    const trimmed = raw.trim() || fallback;
    return trimmed.slice(0, maxLength);
  }

  private sanitizeBoolean(value: unknown, fallback: boolean): boolean {
    if (value === undefined || value === null) return fallback;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true') return true;
      if (normalized === 'false') return false;
    }
    return Boolean(value);
  }

  private normalizeCanvasStyle(value: unknown): Record<string, unknown> | undefined {
    const raw = this.asJsonObject(value);
    if (!raw) return undefined;

    return {
      cornerStyle: this.sanitizeString(raw.cornerStyle, 'rounded', 40),
      cornerRadius: Math.round(this.sanitizeNumber(raw.cornerRadius, 30, { min: 0, max: 64 })),
      borderStyle: this.sanitizeString(raw.borderStyle, 'soft', 40),
      shadowStyle: this.sanitizeString(raw.shadowStyle, 'elevated', 40),
      surfaceMode: this.sanitizeString(raw.surfaceMode, 'auto', 40),
      gridVisible: this.sanitizeBoolean(raw.gridVisible, false),
      gridOpacity: this.sanitizeNumber(raw.gridOpacity, 0.16, { min: 0.04, max: 0.4 }),
    };
  }

  private normalizeSideSeating(value: unknown): Record<string, unknown> | undefined {
    const raw = this.asJsonObject(value);
    if (!raw) return undefined;

    const normalized: Record<string, unknown> = {};
    (['top', 'right', 'bottom', 'left'] as const).forEach((side) => {
      const config = this.asJsonObject(raw[side]);
      if (!config) return;

      const design = this.sanitizeString(config.design ?? config.model, 'dining-side-chair', 80);
      const model = this.sanitizeString(config.model ?? config.design, design, 80);
      const family = config.family === undefined || config.family === null
        ? undefined
        : this.sanitizeString(config.family, 'chair', 40);
      const customColor = config.customColor === undefined || config.customColor === null
        ? undefined
        : this.sanitizeString(config.customColor, '', 24);
      normalized[side] = {
        enabled: this.sanitizeBoolean(config.enabled, design !== 'none'),
        ...(family ? { family } : {}),
        model,
        design,
        style: this.sanitizeString(config.style, 'match-table', 80),
        ...(customColor ? { customColor } : {}),
        count: Math.round(this.sanitizeNumber(config.count, 0, { min: 0, max: 12 })),
        size: Math.round(this.sanitizeNumber(config.size, 100, { min: 55, max: 180 })),
        distance: Math.round(this.sanitizeNumber(config.distance, 5, { min: 0, max: 28 })),
        turn: this.sanitizeString(config.turn, 'auto', 40),
      };
    });

    return normalized;
  }

  private normalizeFloorObject(value: Prisma.JsonValue, index: number): FloorObject | null {
    const item = this.asJsonObject(value);
    if (!item) return null;
    const now = new Date().toISOString();

    return {
      id: this.sanitizeString(item.id, randomUUID(), 80),
      type: this.sanitizeString(item.type, 'label', 60),
      label: item.label === undefined || item.label === null ? undefined : this.sanitizeString(item.label, '', 120),
      x: this.sanitizeNumber(item.x, 80 + index * 20),
      y: this.sanitizeNumber(item.y, 80 + index * 20),
      width: this.sanitizeNumber(item.width, 160, { min: 8, max: 5000 }),
      height: this.sanitizeNumber(item.height, 80, { min: 8, max: 5000 }),
      rotation: this.sanitizeNumber(item.rotation, 0, { min: -360, max: 360 }),
      opacity: this.sanitizeNumber(item.opacity, 100, { min: 0, max: 100 }),
      zIndex: this.sanitizeNumber(item.zIndex, index + 1, { min: 0, max: 99999 }),
      locked: this.sanitizeBoolean(item.locked, false),
      appearance: item.appearance,
      style: item.style,
      metadata: item.metadata,
      createdAt: item.createdAt === undefined || item.createdAt === null ? now : this.sanitizeString(item.createdAt, now, 80),
      updatedAt: item.updatedAt === undefined || item.updatedAt === null ? now : this.sanitizeString(item.updatedAt, now, 80),
    };
  }

  private normalizeZones(value: unknown): FloorZone[] {
    const zones: FloorZone[] = [];

    this.jsonArray(value).forEach((zone, index) => {
      const item = this.asJsonObject(zone);
      if (!item) return;

      const normalized: FloorZone = {
        id: this.sanitizeString(item.id, randomUUID(), 80),
        name: this.sanitizeString(item.name, `Zone ${index + 1}`, 80),
        type: this.sanitizeString(item.type ?? item.zoneType ?? item.purpose, 'custom', 60),
        // Floor-layout item geometry is stored in canvas percentages, not pixels.
        // Keep backend normalization aligned with the editor contract so save/reload
        // never inflates a legitimate zone (for example 24% height) to 40%.
        x: this.sanitizeNumber(item.x, 8 + index * 2, { min: -5000, max: 5000 }),
        y: this.sanitizeNumber(item.y, 8 + index * 2, { min: -5000, max: 5000 }),
        width: this.sanitizeNumber(item.width, 34, { min: 2, max: 5000 }),
        height: this.sanitizeNumber(item.height, 24, { min: 2, max: 5000 }),
        rotation: this.sanitizeNumber(item.rotation, 0, { min: -360, max: 360 }),
        opacity: this.sanitizeNumber(item.opacity, 35, { min: 0, max: 100 }),
        zIndex: this.sanitizeNumber(item.zIndex, index + 1, { min: 0, max: 99999 }),
        locked: this.sanitizeBoolean(item.locked, false),
        color: this.sanitizeString(item.color ?? item.accentColor ?? item.accent, 'emerald', 60),
        floorStyle: this.sanitizeString(item.floorStyle ?? item.floorMaterial ?? item.background ?? item.backgroundStyle, 'clean-light', 100),
        labelVisible: this.sanitizeBoolean(item.labelVisible ?? item.showLabel, true),
        style: item.style,
        metadata: item.metadata,
      };

      const stringFields: Array<[keyof FloorZone, unknown, string, number]> = [
        ['floorPattern', item.floorPattern ?? item.pattern, 'auto', 100],
        ['patternScale', item.patternScale, 'medium', 40],
        ['floorTone', item.floorTone, 'balanced', 40],
        ['borderStyle', item.borderStyle, 'none', 60],
        ['borderColor', item.borderColor, 'slate', 60],
        ['shapeStyle', item.shapeStyle ?? item.shapeType, 'rounded', 60],
        ['cornerMode', item.cornerMode, 'uniform', 60],
        ['zonePreset', item.zonePreset ?? item.preset, 'custom', 100],
        ['labelPosition', item.labelPosition, 'center', 60],
      ];

      stringFields.forEach(([field, value, fallback, maxLength]) => {
        if (value !== undefined && value !== null) {
          (normalized as any)[field] = this.sanitizeString(value, fallback, maxLength);
        }
      });

      const numberFields: Array<[keyof FloorZone, unknown, number, { min?: number; max?: number }]> = [
        ['patternIntensity', item.patternIntensity, 10, { min: 0, max: 100 }],
        ['patternDirection', item.patternDirection, 0, { min: -360, max: 360 }],
        ['patternDensity', item.patternDensity, 100, { min: 50, max: 180 }],
        ['patternStrokeWidth', item.patternStrokeWidth, 100, { min: 40, max: 220 }],
        ['floorBrightness', item.floorBrightness ?? item.brightness, 50, { min: 0, max: 100 }],
        ['floorContrast', item.floorContrast ?? item.contrast, 50, { min: 0, max: 100 }],
        ['borderWidth', item.borderWidth, 1, { min: 0, max: 24 }],
        ['cornerRadius', item.cornerRadius, 20, { min: 0, max: 240 }],
        ['cornerTopLeft', item.cornerTopLeft, 20, { min: 0, max: 240 }],
        ['cornerTopRight', item.cornerTopRight, 20, { min: 0, max: 240 }],
        ['cornerBottomRight', item.cornerBottomRight, 20, { min: 0, max: 240 }],
        ['cornerBottomLeft', item.cornerBottomLeft, 20, { min: 0, max: 240 }],
        ['labelSize', item.labelSize, 12, { min: 6, max: 80 }],
        ['labelRotation', item.labelRotation, 0, { min: 0, max: 359 }],
      ];

      numberFields.forEach(([field, value, fallback, options]) => {
        if (value !== undefined && value !== null) {
          (normalized as any)[field] = this.sanitizeNumber(value, fallback, options);
        }
      });

      if (item.softShadow !== undefined && item.softShadow !== null) {
        normalized.softShadow = this.sanitizeBoolean(item.softShadow, false);
      }

      if (item.patternColor !== undefined && item.patternColor !== null) {
        normalized.patternColor = this.sanitizeString(item.patternColor, '', 24);
      }

      if (item.patternAccentColor !== undefined && item.patternAccentColor !== null) {
        normalized.patternAccentColor = this.sanitizeString(item.patternAccentColor, '', 24);
      }

      if (item.materialPrimaryColor !== undefined && item.materialPrimaryColor !== null) {
        normalized.materialPrimaryColor = this.sanitizeString(item.materialPrimaryColor, '', 24);
      }

      if (item.materialSecondaryColor !== undefined && item.materialSecondaryColor !== null) {
        normalized.materialSecondaryColor = this.sanitizeString(item.materialSecondaryColor, '', 24);
      }

      if (item.customColor !== undefined && item.customColor !== null) {
        normalized.customColor = this.sanitizeString(item.customColor, '', 80);
      }

      zones.push(normalized);
    });

    return zones;
  }

  private normalizeTableVisuals(value: unknown): TableVisualConfig[] {
    const visuals: TableVisualConfig[] = [];

    this.jsonArray(value).forEach((visual) => {
      const item = this.asJsonObject(visual);
      if (!item) return;

      const tableId = this.sanitizeString(item.tableId ?? item.id, '', 80);
      if (!tableId) return;

      const normalized: TableVisualConfig = {
        tableId,
        material: this.sanitizeString(item.material, 'premium-walnut', 80),
        visualStyle: item.visualStyle,
        chairStyle: this.sanitizeString(item.chairStyle, 'wooden-dining-chair', 80),
        chairVisible: this.sanitizeBoolean(item.chairVisible, true),
        chairLayout: item.chairLayout === undefined || item.chairLayout === null
          ? undefined
          : this.sanitizeString(item.chairLayout, 'auto', 80),
        chairMaterial: item.chairMaterial === undefined || item.chairMaterial === null
          ? undefined
          : this.sanitizeString(item.chairMaterial, 'match-table', 80),
        chairCustomColor: item.chairCustomColor === undefined || item.chairCustomColor === null
          ? undefined
          : this.sanitizeString(item.chairCustomColor, '', 24),
        chairSize: item.chairSize === undefined || item.chairSize === null
          ? undefined
          : this.sanitizeNumber(item.chairSize, 100, { min: 55, max: 180 }),
        chairOffset: item.chairOffset === undefined || item.chairOffset === null
          ? undefined
          : this.sanitizeNumber(item.chairOffset, 5, { min: 0, max: 28 }),
        chairTurn: item.chairTurn === undefined || item.chairTurn === null
          ? undefined
          : this.sanitizeString(item.chairTurn, 'auto', 40),
        seatingMode: item.seatingMode === undefined || item.seatingMode === null
          ? undefined
          : this.sanitizeString(item.seatingMode, 'simple', 40),
        seatingDesign: item.seatingDesign === undefined || item.seatingDesign === null
          ? undefined
          : this.sanitizeString(item.seatingDesign, 'chair', 40),
        seatingModel: item.seatingModel === undefined || item.seatingModel === null
          ? undefined
          : this.sanitizeString(item.seatingModel, this.sanitizeString(item.chairStyle, 'wooden-dining-chair', 80), 80),
        sideSeating: this.normalizeSideSeating(item.sideSeating),
        edgeStyle: this.sanitizeString(item.edgeStyle, 'soft-bevel', 80),
        surfacePattern: item.surfacePattern === undefined || item.surfacePattern === null
          ? undefined
          : this.sanitizeString(item.surfacePattern, 'auto', 80),
        grainIntensity: item.grainIntensity === undefined || item.grainIntensity === null
          ? undefined
          : this.sanitizeNumber(item.grainIntensity, 100, { min: 0, max: 160 }),
        labelSize: this.sanitizeNumber(item.labelSize ?? item.labelFontSize, 18, { min: 7, max: 96 }),
        showSeats: this.sanitizeBoolean(item.showSeats, true),
        labelVisible: this.sanitizeBoolean(item.labelVisible, true),
        statusStyle: this.sanitizeString(item.statusStyle, 'dot-ring', 80),
        customColor: item.customColor === undefined || item.customColor === null
          ? undefined
          : this.sanitizeString(item.customColor, '', 80),
        style: item.style,
        metadata: item.metadata,
        zIndex: Math.round(this.sanitizeNumber(item.zIndex, 500, { min: 0, max: 99999 })),
        locked: this.sanitizeBoolean(item.locked, false),
      };

      visuals.push(normalized);
    });

    return visuals;
  }

  private normalizeFloorLayoutJson(
    rawValue: unknown,
    area: { canvasWidth?: number | null; canvasHeight?: number | null; canvasSize?: string | null; layoutObjects?: Prisma.JsonValue | null },
    overrides?: { canvasWidth?: number; canvasHeight?: number; canvasType?: string },
  ): SoftzenoFloorLayoutV1 {
    const raw = this.asJsonObject(rawValue) ?? {};
    const canvasRaw = this.asJsonObject(raw.canvas) ?? {};
    const width = this.sanitizeNumber(overrides?.canvasWidth ?? canvasRaw.width ?? raw.canvasWidth, area.canvasWidth ?? 1200, { min: 300, max: 5000 });
    const height = this.sanitizeNumber(overrides?.canvasHeight ?? canvasRaw.height ?? raw.canvasHeight, area.canvasHeight ?? 720, { min: 300, max: 5000 });
    const gridSize = this.sanitizeNumber(canvasRaw.gridSize ?? raw.gridSize, 24, { min: 4, max: 120 });
    const background = this.sanitizeString(
      canvasRaw.background ?? canvasRaw.backgroundStyle ?? raw.background ?? raw.backgroundStyle ?? overrides?.canvasType ?? area.canvasSize,
      'clean-light',
      80,
    );

    const legacyObjects = this.objectsFromJson(area.layoutObjects);
    const objectsSource = Array.isArray(raw.objects) ? raw.objects : legacyObjects;
    const objects = this.jsonArray(objectsSource)
      .map((object, index) => this.normalizeFloorObject(object, index))
      .filter((object): object is FloorObject => Boolean(object));

    const zones = this.normalizeZones(raw.zones);
    const tableVisuals = this.normalizeTableVisuals(Array.isArray(raw.tableVisuals) ? raw.tableVisuals : raw.tables);
    const layoutObjects = Array.isArray(raw.layoutObjects) ? (raw.layoutObjects as unknown[]) : undefined;

    return {
      version: 1,
      canvas: {
        width,
        height,
        gridSize,
        background,
        canvasSize: this.sanitizeString(
          canvasRaw.canvasSize ?? overrides?.canvasType ?? area.canvasSize,
          'standard',
          40,
        ),
        style: this.normalizeCanvasStyle(canvasRaw.style ?? canvasRaw.canvasStyle),
      },
      zones,
      tableVisuals,
      tables: tableVisuals,
      objects,
      ...(layoutObjects ? { layoutObjects } : {}),
      metadata: raw.metadata,
    };
  }

  // Editor V2 stores an exact item compatibility list as well as the legacy projection.
  // Legacy object endpoints cannot safely edit only one of these representations.
  private assertLegacyFloorObjectWritable(layoutJson: unknown) {
    const raw = this.asJsonObject(layoutJson);
    const metadata = this.asJsonObject(raw?.metadata);
    if (Array.isArray(raw?.layoutObjects) || metadata?.source === 'softzeno-tables-editor') {
      throw new ConflictException('Open the Layout Editor to change objects on this floor. Nothing was overwritten.');
    }
  }

  private async readLegacyFloorObjectState(
    tx: Prisma.TransactionClient, businessId: string, outletId: string, areaId: string,
  ) {
    if (typeof areaId !== 'string' || !areaId.trim()) {
      throw new BadRequestException('Select a floor before changing objects.');
    }
    const current = await this.readLifecycleRevision(tx, businessId, outletId, areaId);
    this.assertLegacyFloorObjectWritable(current.layout?.layoutJson);
    const raw = this.asJsonObject(current.layout?.layoutJson);
    const objects = this.objectsFromJson(Array.isArray(raw?.objects) ? raw.objects : current.area.layoutObjects);
    return { ...current, objects };
  }

  // Retain unknown layout fields, including exact editor items and visual metadata.
  // Only the explicitly changed legacy projection or canvas dimensions are replaced.
  private async syncFloorAreaLayoutRevision(
    tx: Prisma.TransactionClient, businessId: string,
    current: Awaited<ReturnType<TablesService['readLifecycleRevision']>>,
    area: Awaited<ReturnType<TablesService['readLifecycleRevision']>>['area'],
    changes: { objects?: FloorObject[]; canvasWidth?: number; canvasHeight?: number; canvasSize?: string },
  ) {
    const { layout } = current;
    const normalized = this.normalizeFloorLayoutJson(layout?.layoutJson, area, {
      canvasWidth: changes.canvasWidth,
      canvasHeight: changes.canvasHeight,
      canvasType: changes.canvasSize,
    });
    const raw = this.asJsonObject(layout?.layoutJson);
    const rawCanvas = this.asJsonObject(raw?.canvas);
    const nextLayoutJson = {
      ...normalized,
      ...raw,
      canvas: {
        ...normalized.canvas,
        ...rawCanvas,
        ...(changes.canvasWidth !== undefined ? { width: changes.canvasWidth } : {}),
        ...(changes.canvasHeight !== undefined ? { height: changes.canvasHeight } : {}),
        ...(changes.canvasSize !== undefined ? { canvasSize: changes.canvasSize } : {}),
      },
      ...(changes.objects !== undefined ? { objects: changes.objects } : {}),
    };
    if (layout) {
      await tx.floorLayout.update({ where: { id: layout.id }, data: {
        ...(changes.canvasSize !== undefined ? { canvasType: changes.canvasSize } : {}),
        ...(changes.canvasWidth !== undefined ? { canvasWidth: changes.canvasWidth } : {}),
        ...(changes.canvasHeight !== undefined ? { canvasHeight: changes.canvasHeight } : {}),
        // Metadata-only changes must not rewrite the saved layout document.
        ...(Object.keys(changes).length ? { layoutJson: this.toJson(nextLayoutJson) } : {}),
        version: { increment: 1 },
      } });
      return;
    }
    await tx.floorLayout.create({ data: {
      businessId, areaId: area.id, canvasType: area.canvasSize ?? normalized.canvas.background,
      canvasWidth: normalized.canvas.width, canvasHeight: normalized.canvas.height,
      layoutJson: this.toJson(nextLayoutJson), isActive: true,
    } });
  }

  private toJson(value: unknown): Prisma.InputJsonValue {
    return value as Prisma.InputJsonValue;
  }

  private async assertArea(businessId: string, outletId: string, areaId?: string | null, reader: Prisma.TransactionClient = this.prisma) {
    if (!areaId) {
      const area = await reader.floorArea.findFirst({
        where: { businessId, outletId, isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });

      if (!area) {
        throw new NotFoundException('Floor area not found');
      }

      return area;
    }

    const area = await reader.floorArea.findFirst({
      where: { id: areaId, businessId, outletId },
    });

    if (!area) {
      throw new ForbiddenException('You do not have access to this floor area');
    }

    return area;
  }

  async create(businessId: string, outletId: string, dto: CreateTableDto) {
    const area = await this.assertArea(businessId, outletId, dto.areaId);

    return this.runSerializableTableLifecycle(async (tx) => {
      const currentRevision = await this.readLifecycleRevision(tx, businessId, outletId, area.id);
      const name = dto.name.trim();
      const duplicate = await tx.restaurantTable.findFirst({
        where: {
          businessId,
          outletId,
          areaId: area.id,
          name: {
            equals: name,
            mode: 'insensitive',
          },
        },
      });

      if (duplicate) {
        throw new ConflictException('Table name already exists in this floor area');
      }

      const created = await tx.restaurantTable.create({
        data: {
          businessId,
          outletId,
          areaId: area.id,
          name,
          capacity: dto.seats,
          seats: dto.seats,
          status: 'Free',
          shape: dto.shape ?? 'round',
          x: (dto as any).x ?? 120,
          y: (dto as any).y ?? 120,
          width: (dto as any).width ?? 120,
          height: (dto as any).height ?? 120,
          rotation: dto.rotation ?? 0,
          opacity: dto.opacity ?? 100,
        },
        select: this.tableSelect(),
      });
      await this.advanceLifecycleRevision(tx, businessId, currentRevision);
      return created;
    });
  }

  private normalizeLayoutTableName(value: string | undefined) {
    const name = String(value ?? '').trim();
    return name ? name.slice(0, 80) : undefined;
  }

  private collectAllocatedTableNumbers(names: readonly string[]) {
    const used = new Set<number>();
    for (const name of names) {
      const normalized = name.trim();
      const match = normalized.match(/^(?:t(?:able)?[\s-]*)?(\d+)$/i);
      if (!match) continue;
      const value = Number(match[1]);
      if (Number.isSafeInteger(value) && value > 0) used.add(value);
    }
    return used;
  }

  private allocateTableName(usedNames: Set<string>, usedNumbers: Set<number>) {
    let number = 1;
    while (usedNumbers.has(number) || usedNames.has(`t-${number}`)) number += 1;
    usedNumbers.add(number);
    const name = `T-${number}`;
    usedNames.add(name.toLowerCase());
    return name;
  }

  private async runSerializableTableLifecycle<T>(
    operation: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    const maximumAttempts = 3;
    for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
      try {
        return await this.prisma.$transaction(operation, {
          isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        });
      } catch (error) {
        const retryable =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2034';
        if (!retryable) throw error;
        if (attempt === maximumAttempts) {
          throw new ConflictException('The floor changed during the table operation. Your edits are still open.');
        }
      }
    }
    throw new ConflictException('Table lifecycle transaction could not be completed');
  }

  // Read and advance the same revision inside the lifecycle transaction.
  // Never acquire a fresh revision on behalf of an outdated editor.
  private async assertNoNativeDesignDraft(tx: Prisma.TransactionClient, businessId: string, outletId: string, areaId: string, archiveOnly = false) {
    const eligibility = await legacyDesignWriteEligibility(tx, businessId, outletId, areaId, archiveOnly);
    if (eligibility !== 'allowed') throw new ConflictException('This floor has a saved design draft or inconsistent floor scope. Legacy layout changes are disabled until controlled reconciliation is available.');
  }

  private async readLifecycleRevision(
    tx: Prisma.TransactionClient, businessId: string, outletId: string,
    areaId: string, expected?: FloorLifecycleRevisionDto,
  ) {
    const area = await tx.floorArea.findFirst({ where: { id: areaId, businessId, outletId } });
    if (!area) throw new ForbiddenException('You do not have access to this floor area');
    await this.assertNoNativeDesignDraft(tx, businessId, outletId, areaId);
    const layout = await tx.floorLayout.findFirst({
      where: { businessId, areaId, isActive: true }, orderBy: { updatedAt: 'desc' },
    });
    if (expected) {
      if (expected.areaId !== areaId || typeof expected.expectedLayoutId !== 'string' ||
          expected.expectedLayoutId.length > 120 || !Number.isInteger(expected.expectedVersion) ||
          expected.expectedVersion < 0 || expected.expectedVersion > 2147483647 ||
          (expected.expectedLayoutId === '') !== (expected.expectedVersion === 0)) {
        throw new BadRequestException('Open the latest floor before changing tables.');
      }
      if (expected.expectedLayoutId !== (layout?.id ?? '') || expected.expectedVersion !== (layout?.version ?? 0)) {
        throw new ConflictException('This floor has newer saved changes. Your edits are still open; nothing was overwritten.');
      }
    }
    return { area, layout };
  }

  private async advanceLifecycleRevision(
    tx: Prisma.TransactionClient, businessId: string,
    current: Awaited<ReturnType<TablesService['readLifecycleRevision']>>,
  ) {
    const { area, layout } = current;
    const select = { id: true, areaId: true, version: true } as const;
    if (layout) {
      return tx.floorLayout.update({ where: { id: layout.id }, data: { version: { increment: 1 } }, select });
    }
    const normalized = this.normalizeFloorLayoutJson(undefined, area);
    return tx.floorLayout.create({ data: {
      businessId, areaId: area.id, canvasType: area.canvasSize ?? normalized.canvas.background,
      canvasWidth: normalized.canvas.width, canvasHeight: normalized.canvas.height,
      layoutJson: this.toJson(normalized), isActive: true,
    }, select });
  }

  async createLayoutTables(
    businessId: string,
    outletId: string,
    dto: CreateLayoutTablesDto,
  ) {
    const requests = dto.tables.map((table) => ({
      ...table,
      id: table.id.trim(),
      areaId: table.areaId.trim(),
    }));
    if (requests.some((table) => !table.id || !table.areaId)) {
      throw new BadRequestException('Table and floor area identities are required');
    }
    const requestedIds = requests.map((table) => table.id);
    if (new Set(requestedIds).size !== requestedIds.length) {
      throw new BadRequestException('Duplicate table identities were supplied');
    }
    if (
      requests.some(
        (table) =>
          table.x < 0 ||
          table.y < 0 ||
          table.width <= 0 ||
          table.height <= 0 ||
          table.x + table.width > 100 ||
          table.y + table.height > 100,
      )
    ) {
      throw new BadRequestException(
        'Table geometry must remain completely inside its floor area',
      );
    }

    return this.runSerializableTableLifecycle(async (tx) => {
      const areaIds = [...new Set(requests.map((table) => table.areaId))];
      if (areaIds.length !== 1 || areaIds[0] !== dto.areaId) {
        throw new BadRequestException('Table operations must belong to the opened floor.');
      }
      const currentRevision = await this.readLifecycleRevision(tx, businessId, outletId, dto.areaId, dto);
      const areas = await tx.floorArea.findMany({
        where: { businessId, outletId, id: { in: areaIds } },
        select: { id: true, name: true },
      });
      if (areas.length !== areaIds.length) {
        throw new ForbiddenException('One or more floor areas are unavailable');
      }
      const areaNameById = new Map(areas.map((area) => [area.id, area.name]));

      const existingById = await tx.restaurantTable.findMany({
        where: { id: { in: requestedIds } },
        select: this.tableSelect(),
      });
      for (const existing of existingById) {
        const request = requests.find((table) => table.id === existing.id);
        if (
          !request ||
          existing.businessId !== businessId ||
          existing.outletId !== outletId ||
          (existing.areaId !== null && existing.areaId !== request.areaId)
        ) {
          throw new ConflictException('A requested table identity is already in use');
        }
      }
      const existingMap = new Map(existingById.map((table) => [table.id, table]));

      const namesByArea = new Map<string, Set<string>>();
      const numbersByArea = new Map<string, Set<number>>();
      for (const areaId of areaIds) {
        const rows = await tx.restaurantTable.findMany({
          where: { businessId, outletId, areaId },
          select: { name: true },
        });
        namesByArea.set(
          areaId,
          new Set(rows.map((row) => row.name.trim().toLowerCase()).filter(Boolean)),
        );
        numbersByArea.set(
          areaId,
          this.collectAllocatedTableNumbers(rows.map((row) => row.name)),
        );
      }

      const created = [];
      for (const request of requests) {
        const existing = existingMap.get(request.id);
        if (existing && existing.areaId !== null) {
          created.push(existing);
          continue;
        }

        const usedNames = namesByArea.get(request.areaId)!;
        const usedNumbers = numbersByArea.get(request.areaId)!;
        const requestedName = this.normalizeLayoutTableName(request.name);
        let name: string;
        if (requestedName) {
          if (usedNames.has(requestedName.toLowerCase())) {
            throw new ConflictException(
              `Table name already exists in ${areaNameById.get(request.areaId) ?? 'this floor area'}`,
            );
          }
          name = requestedName;
          usedNames.add(name.toLowerCase());
          const numeric = this.collectAllocatedTableNumbers([name]);
          numeric.forEach((value) => usedNumbers.add(value));
        } else {
          name = this.allocateTableName(usedNames, usedNumbers);
        }

        if (existing) {
          const restored = await tx.restaurantTable.update({
            where: { id: request.id },
            data: {
              areaId: request.areaId,
              name,
              capacity: request.seats,
              seats: request.seats,
              status: 'Free',
              shape: request.shape,
              x: request.x,
              y: request.y,
              width: request.width,
              height: request.height,
              rotation: request.rotation ?? 0,
              opacity: request.opacity ?? 100,
            },
            select: this.tableSelect(),
          });
          created.push(restored);
          continue;
        }

        const table = await tx.restaurantTable.create({
          data: {
            id: request.id,
            businessId,
            outletId,
            areaId: request.areaId,
            name,
            capacity: request.seats,
            seats: request.seats,
            status: 'Free',
            shape: request.shape,
            x: request.x,
            y: request.y,
            width: request.width,
            height: request.height,
            rotation: request.rotation ?? 0,
            opacity: request.opacity ?? 100,
          },
          select: this.tableSelect(),
        });
        created.push(table);
      }

      const revision = await this.advanceLifecycleRevision(tx, businessId, currentRevision);
      return { tables: created, revision };
    });
  }

  async deleteLayoutTables(
    businessId: string,
    outletId: string,
    dto: DeleteLayoutTablesDto,
  ) {
    if (!dto) throw new BadRequestException('Open the latest floor before changing tables.');
    return this.deleteLayoutTablesInternal(businessId, outletId, dto, dto);
  }

  private async deleteLayoutTablesInternal(
    businessId: string, outletId: string,
    dto: Pick<DeleteLayoutTablesDto, 'ids' | 'confirmHistoricalArchive'>,
    expected?: FloorLifecycleRevisionDto,
  ) {
    const ids = [...new Set(dto.ids.map((id) => id.trim()).filter(Boolean))];
    if (ids.length !== dto.ids.length) {
      throw new BadRequestException('Duplicate or empty table identities were supplied');
    }

    return this.runSerializableTableLifecycle(async (tx) => {
      for (const tableId of [...ids].sort()) {
        await this.acquireTableOperationalLock(
          tx,
          businessId,
          tableId,
        );
      }

      const tables = await tx.restaurantTable.findMany({
        where: { businessId, outletId, id: { in: ids }, areaId: { not: null } },
        select: {
          id: true,
          name: true,
          status: true,
          areaId: true,
        },
      });
      if (tables.length !== ids.length) {
        throw new NotFoundException('One or more active-layout tables were not found');
      }

      const areaIds = [...new Set(tables.map(table => table.areaId))];
      const areaId = areaIds[0];
      if (areaIds.length !== 1 || !areaId || (expected && expected.areaId !== areaId)) {
        throw new BadRequestException('Table operations must belong to one opened floor.');
      }
      const currentRevision = await this.readLifecycleRevision(tx, businessId, outletId, areaId, expected);
      for (const table of tables) {
        if (this.normalizeStatus(table.status) !== 'FREE') {
          throw new BadRequestException(
            `Table ${table.name} must be free before it can be removed from the layout`,
          );
        }
      }

      /*
       * R57 OPERATIONAL DEPENDENCY AUTHORITY
       * Historical orders must never trap a Free table on the floor forever.
       * Only work attached to a currently OPEN Business Day can be a live
       * operational blocker. BILLED rows on closed/previous days are history.
       */
      const openBusinessDays = await tx.businessDay.findMany({
        where: {
          businessId,
          outletId,
          status: BusinessDayStatus.OPEN,
        },
        select: { id: true },
      });
      const openBusinessDayIds = openBusinessDays.map((day) => day.id);

      const [activeOrders, activeReservations, orderHistory, reservationHistory] =
        await Promise.all([
          openBusinessDayIds.length > 0
            ? tx.order.findMany({
                where: {
                  businessId,
                  tableId: { in: ids },
                  businessDayId: { in: openBusinessDayIds },
                  OR: [
                    { status: OrderStatus.BILLED },
                    {
                      status: OrderStatus.SENT_TO_KITCHEN,
                      items: {
                        some: {
                          status: { not: OrderItemStatus.CANCELLED },
                          quantity: { gt: 0 },
                        },
                      },
                    },
                    {
                      status: OrderStatus.OPEN,
                      items: {
                        some: {
                          status: { not: OrderItemStatus.CANCELLED },
                          quantity: { gt: 0 },
                        },
                      },
                    },
                  ],
                },
                select: {
                  id: true,
                  tableId: true,
                  businessDayId: true,
                  orderNumber: true,
                  status: true,
                },
                orderBy: { updatedAt: 'desc' },
              })
            : Promise.resolve([]),
          tx.tableReservation.findMany({
            where: {
              businessId,
              tableId: { in: ids },
              status: {
                in: ['RESERVED', 'SEATED'],
              },
            },
            select: {
              id: true,
              tableId: true,
              customerName: true,
              reservedAt: true,
              status: true,
            },
            orderBy: { reservedAt: 'asc' },
          }),
          tx.order.groupBy({
            by: ['tableId'],
            where: { businessId, tableId: { in: ids } },
            _count: { _all: true },
          }),
          tx.tableReservation.groupBy({
            by: ['tableId'],
            where: { businessId, tableId: { in: ids } },
            _count: { _all: true },
          }),
        ]);

      const tableById = new Map(tables.map((table) => [table.id, table] as const));
      const activeOrderByTable = new Map<string, (typeof activeOrders)[number]>();
      for (const order of activeOrders) {
        if (order.tableId && !activeOrderByTable.has(order.tableId)) {
          activeOrderByTable.set(order.tableId, order);
        }
      }
      const activeReservationByTable = new Map(
        activeReservations.map((reservation) => [reservation.tableId, reservation] as const),
      );

      for (const id of ids) {
        const table = tableById.get(id)!;
        const activeOrder = activeOrderByTable.get(id);
        if (activeOrder) {
          throw new ConflictException({
            code: 'TABLE_ACTIVE_DEPENDENCY',
            dependency: 'ORDER',
            table: { id: table.id, name: table.name },
            order: {
              id: activeOrder.id,
              orderNumber: activeOrder.orderNumber,
              status: activeOrder.status,
              businessDayId: activeOrder.businessDayId,
            },
            message: `Table ${table.name} is still attached to active order #${activeOrder.orderNumber} (${activeOrder.status}) on the current Business Day`,
          });
        }
        const activeReservation = activeReservationByTable.get(id);
        if (activeReservation) {
          throw new ConflictException({
            code: 'TABLE_ACTIVE_DEPENDENCY',
            dependency: 'RESERVATION',
            table: { id: table.id, name: table.name },
            reservation: {
              id: activeReservation.id,
              customerName: activeReservation.customerName,
              reservedAt: activeReservation.reservedAt,
              status: activeReservation.status,
            },
            message:
              activeReservation.status === 'SEATED'
                ? `Table ${table.name} still has a seated reservation lifecycle and cannot be removed until the table is governed-clear`
                : `Table ${table.name} has an active reservation and cannot be removed yet`,
          });
        }
      }

      const historyIds = new Set<string>();
      for (const row of orderHistory) {
        if (row.tableId && row._count._all > 0) historyIds.add(row.tableId);
      }
      for (const row of reservationHistory) {
        if (row._count._all > 0) historyIds.add(row.tableId);
      }

      const archivedIds = ids.filter((id) => historyIds.has(id));
      const hardDeletedIds = ids.filter((id) => !historyIds.has(id));

      if (archivedIds.length > 0 && dto.confirmHistoricalArchive !== true) {
        throw new ConflictException({
          code: 'TABLE_HISTORY_ARCHIVE_REQUIRED',
          message:
            archivedIds.length === 1
              ? `Table ${tableById.get(archivedIds[0])?.name ?? archivedIds[0]} has historical operational records and must be archived instead of permanently deleted`
              : `${archivedIds.length} selected tables have historical operational records and must be archived instead of permanently deleted`,
          tables: archivedIds.map((id) => ({
            id,
            name: tableById.get(id)?.name ?? id,
          })),
        });
      }

      if (archivedIds.length > 0) {
        await tx.restaurantTable.updateMany({
          where: { businessId, outletId, id: { in: archivedIds } },
          data: {
            areaId: null,
            status: 'Free',
          },
        });
      }

      if (hardDeletedIds.length > 0) {
        await tx.restaurantTable.deleteMany({
          where: { businessId, outletId, id: { in: hardDeletedIds } },
        });
      }

      const revision = await this.advanceLifecycleRevision(tx, businessId, currentRevision);
      return {
        success: true,
        revision,
        deletedIds: ids,
        archivedIds,
        hardDeletedIds,
      };
    });
  }

  async findRemovedLayoutTables(businessId: string, outletId: string) {
    const tables = await this.prisma.restaurantTable.findMany({
      where: {
        businessId,
        outletId,
        areaId: null,
      },
      orderBy: { updatedAt: 'desc' },
      select: this.tableSelect(),
    });
    const ids = tables.map((table) => table.id);
    if (ids.length === 0) return [];

    const [orderHistory, reservationHistory] = await Promise.all([
      this.prisma.order.groupBy({
        by: ['tableId'],
        where: { businessId, tableId: { in: ids } },
        _count: { _all: true },
      }),
      this.prisma.tableReservation.groupBy({
        by: ['tableId'],
        where: { businessId, tableId: { in: ids } },
        _count: { _all: true },
      }),
    ]);
    const orderCounts = new Map(
      orderHistory
        .filter((row) => Boolean(row.tableId))
        .map((row) => [row.tableId as string, row._count._all] as const),
    );
    const reservationCounts = new Map(
      reservationHistory.map((row) => [row.tableId, row._count._all] as const),
    );

    return tables.map((table) => ({
      ...table,
      removedAt: table.updatedAt,
      history: {
        orders: orderCounts.get(table.id) ?? 0,
        reservations: reservationCounts.get(table.id) ?? 0,
      },
    }));
  }

  async findAll(businessId: string, outletId: string) {
    return this.prisma.restaurantTable.findMany({
      where: { businessId, outletId, areaId: { not: null } },
      orderBy: { createdAt: 'asc' },
      select: this.tableSelect(),
    });
  }

  async findByArea(businessId: string, outletId: string, areaId: string) {
    await this.assertArea(businessId, outletId, areaId);

    return this.prisma.restaurantTable.findMany({
      where: { businessId, outletId, areaId },
      orderBy: { createdAt: 'asc' },
      select: this.tableSelect(),
    });
  }

  async update(businessId: string, outletId: string, tableId: string, dto: UpdateTableDto) {
    return this.runSerializableTableLifecycle(async (tx) => {
      const table = await tx.restaurantTable.findFirst({
        where: { id: tableId, businessId, outletId },
      });

      if (!table) {
        throw new NotFoundException('Table not found');
      }

      const currentRevision = table.areaId
        ? await this.readLifecycleRevision(tx, businessId, outletId, table.areaId)
        : null;
      if (dto.name !== undefined) {
        const name = dto.name.trim();
        const duplicate = await tx.restaurantTable.findFirst({
          where: {
            businessId,
            outletId,
            areaId: table.areaId,
            id: { not: tableId },
            name: {
              equals: name,
              mode: 'insensitive',
            },
          },
        });

        if (duplicate) {
          throw new ConflictException('Table name already exists in this floor area');
        }
      }

      const updated = await tx.restaurantTable.update({
        where: { id: tableId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.seats !== undefined ? { seats: dto.seats, capacity: dto.seats } : {}),
          ...(dto.capacity !== undefined ? { capacity: dto.capacity } : {}),
          ...(dto.shape !== undefined ? { shape: dto.shape } : {}),
          ...(dto.x !== undefined ? { x: dto.x } : {}),
          ...(dto.y !== undefined ? { y: dto.y } : {}),
          ...(dto.width !== undefined ? { width: dto.width } : {}),
          ...(dto.height !== undefined ? { height: dto.height } : {}),
          ...(dto.rotation !== undefined ? { rotation: dto.rotation } : {}),
          ...(dto.opacity !== undefined ? { opacity: dto.opacity } : {}),
        },
        select: this.tableSelect(),
      });
      if (currentRevision) await this.advanceLifecycleRevision(tx, businessId, currentRevision);
      return updated;
    });
  }

  async remove(id: string, user: any, outletId: string) {
    const result = await this.deleteLayoutTablesInternal(user.businessId, outletId, {
      ids: [id],
      confirmHistoricalArchive: true,
    });

    return {
      ...result,
      message:
        result.archivedIds.length > 0
          ? 'Table removed from the active layout and historical records preserved'
          : 'Table deleted successfully',
    };
  }

  async findAreas(user: any, outletId: string, includeInactive = false) {
    const areas = await this.prisma.floorArea.findMany({
      where: {
        businessId: user.businessId,
        outletId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      include: {
        _count: { select: { tables: true, layouts: true } },
      },
    });

    const drafts = includeInactive && areas.length ? await this.prisma.tablesCollaborationDraft.findMany({
      where: { areaId: { in: areas.map(area => area.id) } },
      select: { id: true, areaId: true, businessId: true, outletId: true, revision: true, leaseExpiresAt: true, _count: { select: { operations: true } } },
    }) : [];
    const emptyIds = includeInactive ? areas.filter(area => area._count.tables === 0).map(area => area.id) : [];
    const historicalLayouts = emptyIds.length ? await this.prisma.$queryRaw<Array<{ areaId: string }>>(Prisma.sql`
      SELECT DISTINCT "areaId" FROM "FloorLayout" WHERE "areaId" IN (${Prisma.join(emptyIds)})
      AND ("businessId"<>${user.businessId} OR NOT COALESCE("layoutJson"->'version'='1'::jsonb
        AND jsonb_typeof("layoutJson"->'canvas')='object' AND jsonb_typeof("layoutJson"->'zones')='array' AND jsonb_typeof("layoutJson"->'objects')='array'
        AND ("layoutJson" ? 'tableVisuals' OR "layoutJson" ? 'tables')
        AND (NOT ("layoutJson" ? 'tableVisuals') OR "layoutJson"->'tableVisuals'='[]'::jsonb)
        AND (NOT ("layoutJson" ? 'tables') OR "layoutJson"->'tables'='[]'::jsonb), false))
    `) : [];
    const historicalAreaIds = new Set(historicalLayouts.map(row => row.areaId));
    const draftByArea = new Map(drafts.map(draft => [draft.areaId, draft]));
    return areas.map((area) => {
      const layoutObjects = this.objectsFromJson(area.layoutObjects);
      const draft = draftByArea.get(area.id);
      const eligibility = floorDeleteEligibility(area, area._count.tables, draft ? [{ ...draft, leaseActive: !!draft.leaseExpiresAt && draft.leaseExpiresAt.getTime() > Date.now(), receiptCount: draft._count.operations }] : []);
      if (historicalAreaIds.has(area.id)) return { ...area, layoutObjects, hardDeleteEligible: false, hardDeleteDraft: null, hardDeleteBlockers: [...eligibility.hardDeleteBlockers, 'Historical table layouts or an unverified layout format'] };
      return { ...area, layoutObjects, ...eligibility };
    });
  }

  async reorderAreas(areaIds: string[], user: any, outletId: string) {
    if (areaIds.length === 0 || new Set(areaIds).size !== areaIds.length) {
      throw new BadRequestException('A unique ordered list of floors is required');
    }

    const current = await this.prisma.floorArea.findMany({
      where: { businessId: user.businessId, outletId },
      select: { id: true },
    });
    const currentIds = new Set(current.map((area) => area.id));

    if (current.length !== areaIds.length || areaIds.some((id) => !currentIds.has(id))) {
      throw new BadRequestException(
        'Reorder must include every floor in the current outlet exactly once',
      );
    }

    await this.prisma.$transaction(
      async (tx: Prisma.TransactionClient) => {
        for (let index = 0; index < areaIds.length; index += 1) {
          await tx.floorArea.updateMany({
            where: {
              id: areaIds[index],
              businessId: user.businessId,
              outletId,
            },
            data: { sortOrder: index },
          });
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );

    return this.findAreas(user, outletId, true);
  }

  async createArea(dto: CreateTableAreaDto, user: any, outletId: string) {
    const name = dto.name.trim();

    const existingArea = await this.prisma.floorArea.findFirst({
      where: {
        businessId: user.businessId,
        outletId,
        name: {
          equals: name,
          mode: 'insensitive',
        },
      },
    });

    if (existingArea) {
      throw new ConflictException('Floor name already exists in this outlet');
    }

    let sortOrder = dto.sortOrder;
    if (sortOrder === undefined) {
      const aggregate = await this.prisma.floorArea.aggregate({
        where: { businessId: user.businessId, outletId },
        _max: { sortOrder: true },
      });
      sortOrder = (aggregate._max.sortOrder ?? -1) + 1;
    }

    const area = await this.prisma.floorArea.create({
      data: {
        businessId: user.businessId,
        outletId,
        name,
        description: dto.description?.trim() || null,
        sortOrder,
        isActive: dto.isActive ?? true,
        canvasSize: dto.canvasSize ?? 'standard',
        canvasWidth: dto.canvasWidth ?? 1200,
        canvasHeight: dto.canvasHeight ?? 720,
        layoutObjects: this.toJson(Array.isArray(dto.layoutObjects) ? dto.layoutObjects : []),
      },
      include: { _count: { select: { tables: true, layouts: true } } },
    });

    return {
      ...area,
      layoutObjects: this.objectsFromJson(area.layoutObjects),
      hardDeleteEligible: true,
      hardDeleteBlockers: [],
    };
  }

  async updateArea(id: string, dto: UpdateTableAreaDto, user: any, outletId: string) {
    return this.runSerializableTableLifecycle(async (tx) => {
      const area = await tx.floorArea.findFirst({
        where: { id, businessId: user.businessId, outletId },
      });

      if (!area) {
        throw new NotFoundException('Floor area not found');
      }

      const visibilityOnly = typeof dto.isActive === 'boolean' && Object.entries(dto).every(([key,value]) => value === undefined || key === "isActive");
      await this.assertNoNativeDesignDraft(tx, user.businessId, outletId, id, visibilityOnly);
      const layout = await tx.floorLayout.findFirst({
        where: { businessId: user.businessId, areaId: id, isActive: true },
        orderBy: { updatedAt: 'desc' },
      });
      const nativeDrafts = visibilityOnly ? await tx.$queryRaw<Array<{ sourceLayoutId: string; sourceVersion: number; leaseActive: boolean }>>(Prisma.sql`
        SELECT "sourceLayoutId", "sourceVersion", COALESCE("leaseExpiresAt" > clock_timestamp(), false) AS "leaseActive"
        FROM "TablesCollaborationDraft" WHERE "areaId"=${id} AND "businessId"=${user.businessId} AND "outletId"=${outletId}
          AND ("items"->0->>'kind')='softzeno-native-document-v2' FOR UPDATE
      `) : [];
      const preserveNativeSource = nativeDrafts.length === 1;
      if (nativeDrafts.length > 1 || (preserveNativeSource && dto.isActive === true && (!layout || nativeDrafts[0].leaseActive || nativeDrafts[0].sourceLayoutId !== layout.id || nativeDrafts[0].sourceVersion !== layout.version))) {
        throw new ConflictException('The saved draft source changed or an editor lease is active. Keep the floor deactivated until reconciliation.');
      }
      let replacementObjects: FloorObject[] | undefined;
      if (dto.layoutObjects !== undefined) {
        this.assertLegacyFloorObjectWritable(layout?.layoutJson);
        if (!Array.isArray(dto.layoutObjects)) {
          throw new BadRequestException('Floor objects must be an array.');
        }
        replacementObjects = this.objectsFromJson(this.jsonArray(dto.layoutObjects));
        if (replacementObjects.length !== dto.layoutObjects.length ||
            new Set(replacementObjects.map((object) => object.id)).size !== replacementObjects.length) {
          throw new BadRequestException('Floor objects must have unique identities and valid records.');
        }
      }

      if (dto.name !== undefined) {
        const name = dto.name.trim();
        const duplicateArea = await tx.floorArea.findFirst({
          where: {
            businessId: user.businessId,
            outletId,
            id: { not: id },
            name: {
              equals: name,
              mode: 'insensitive',
            },
          },
        });

        if (duplicateArea) {
          throw new ConflictException('Floor name already exists in this outlet');
        }
      }

      if (dto.isActive === false && area.isActive) {
        const tableIds = (await tx.restaurantTable.findMany({
          where: { businessId: user.businessId, outletId, areaId: id },
          select: { id: true },
        })).map((table) => table.id);

        if (tableIds.length > 0) {
          const [activeReservations, activeOrders] = await Promise.all([
            tx.tableReservation.count({
              where: {
                businessId: user.businessId,
                tableId: { in: tableIds },
                status: { in: ['RESERVED', 'SEATED'] },
              },
            }),
            tx.order.count({
              where: {
                businessId: user.businessId,
                tableId: { in: tableIds },
                status: {
                  in: [OrderStatus.OPEN, OrderStatus.SENT_TO_KITCHEN, OrderStatus.BILLED],
                },
                businessDay: {
                  outletId,
                  status: BusinessDayStatus.OPEN,
                },
              },
            }),
          ]);

          if (activeReservations > 0 || activeOrders > 0) {
            throw new ConflictException({
              code: 'FLOOR_CURRENTLY_IN_USE',
              message:
                'This floor has active orders or reservations and cannot be deactivated until the current operational lifecycle is cleared.',
              activeOrders,
              activeReservations,
            });
          }
        }
      }

      const updatedArea = await tx.floorArea.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description?.trim() || null }
            : {}),
          ...(dto.sortOrder !== undefined ? { sortOrder: dto.sortOrder } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.canvasSize !== undefined ? { canvasSize: dto.canvasSize } : {}),
          ...(dto.canvasWidth !== undefined ? { canvasWidth: dto.canvasWidth } : {}),
          ...(dto.canvasHeight !== undefined ? { canvasHeight: dto.canvasHeight } : {}),
          ...(replacementObjects !== undefined ? { layoutObjects: this.toJson(replacementObjects) } : {}),
        },
        include: { _count: { select: { tables: true, layouts: true } } },
      });

      const savedCanvas = this.asJsonObject(this.asJsonObject(layout?.layoutJson)?.canvas);
      const changes = {
        ...(dto.canvasWidth !== undefined && (updatedArea.canvasWidth !== area.canvasWidth || (layout && (layout.canvasWidth !== updatedArea.canvasWidth || savedCanvas?.width !== updatedArea.canvasWidth))) ? { canvasWidth: updatedArea.canvasWidth } : {}),
        ...(dto.canvasHeight !== undefined && (updatedArea.canvasHeight !== area.canvasHeight || (layout && (layout.canvasHeight !== updatedArea.canvasHeight || savedCanvas?.height !== updatedArea.canvasHeight))) ? { canvasHeight: updatedArea.canvasHeight } : {}),
        ...(dto.canvasSize !== undefined && (updatedArea.canvasSize !== area.canvasSize || (layout && (layout.canvasType !== updatedArea.canvasSize || savedCanvas?.canvasSize !== updatedArea.canvasSize))) ? { canvasSize: updatedArea.canvasSize } : {}),
        ...(replacementObjects !== undefined ? { objects: replacementObjects } : {}),
      };
      if (!preserveNativeSource && (Object.keys(changes).length || updatedArea.name !== area.name ||
          updatedArea.description !== area.description || updatedArea.isActive !== area.isActive)) {
        await this.syncFloorAreaLayoutRevision(tx, user.businessId, { area, layout }, updatedArea, changes);
      }

      const layoutObjects = this.objectsFromJson(updatedArea.layoutObjects);
      const drafts = await tx.tablesCollaborationDraft.findMany({ where: { areaId: id },
        select: { id: true, businessId: true, outletId: true, revision: true, leaseExpiresAt: true, _count: { select: { operations: true } } } });
      const eligibility = floorDeleteEligibility(updatedArea, updatedArea._count.tables, drafts.map(draft => ({ ...draft, leaseActive: !!draft.leaseExpiresAt && draft.leaseExpiresAt.getTime() > Date.now(), receiptCount: draft._count.operations })));
      return { ...updatedArea, layoutObjects, ...eligibility };
    });
  }

  async deleteArea(id: string, user: any, outletId: string, confirmation?: unknown) {
    const discard = parseDraftDiscard(confirmation);
    if (discard === undefined) throw new BadRequestException('Invalid saved-draft deletion confirmation. Refresh the floor manager.');
    try {
      await this.prisma.$transaction(
        async (tx: Prisma.TransactionClient) => {
          const lockedArea = await tx.$queryRaw<Array<{ id: string; isActive: boolean }>>(Prisma.sql`
            SELECT "id", "isActive"
            FROM "FloorArea"
            WHERE "id" = ${id}
              AND "businessId" = ${user.businessId}
              AND "outletId" = ${outletId}
            FOR UPDATE
          `);

          if (lockedArea.length !== 1) {
            throw new NotFoundException('Floor area not found');
          }

          // All references to the floor block deletion, including inconsistent tenant rows.
          const tableCount = await tx.restaurantTable.count({ where: { areaId: id } });

          if (tableCount > 0) {
            throw new ConflictException({
              code: 'FLOOR_ARCHIVE_REQUIRED',
              message:
                'This floor still contains tables and cannot be permanently deleted. Remove the tables or deactivate the floor instead.',
              canDeactivate: true,
              tableCount,
            });
          }

          const layouts = await tx.floorLayout.findMany({ where: { areaId: id }, select: { id: true, businessId: true, version: true, layoutJson: true } });
          if (layouts.some(layout => layout.businessId !== user.businessId || !designOnlyLayout(layout.layoutJson))) {
            throw new ConflictException({ code: 'FLOOR_DESIGN_ONLY_REQUIRED', message: 'The floor has table layout history, an unsupported layout or inconsistent scope. Keep it deactivated.' });
          }
          // Actual database relationships must be the known floor/design-only references.
          // Unknown foreign keys can signify a new operational or audit dependency.
          const edges = await tx.$queryRaw<FloorForeignKey[]>(Prisma.sql`
            SELECT c.conrelid::regclass::text AS "fromTable", c.confrelid::regclass::text AS "toTable",
              ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY AS k(attnum, ord) JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=k.attnum ORDER BY k.ord) AS "fromColumns",
              ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY AS k(attnum, ord) JOIN pg_attribute a ON a.attrelid=c.confrelid AND a.attnum=k.attnum ORDER BY k.ord) AS "toColumns"
            FROM pg_constraint c WHERE c.contype='f' AND c.confrelid IN (to_regclass('"FloorArea"'),to_regclass('"FloorLayout"'),to_regclass('"TablesCollaborationDraft"'),to_regclass('"TablesCollaborationOperation"'))
          `);
          if (!knownFloorForeignKeys(edges)) throw new ConflictException({ code: 'FLOOR_DEPENDENCIES_UNKNOWN', message: 'Database floor dependencies could not be verified. Keep this floor deactivated.' });

          // Never discard a saved draft implicitly. Explicit discard is allowed only for an
          // inactive design-only floor with no live table references and verified history.
          const drafts = await tx.$queryRaw<Array<{
            id: string; businessId: string; outletId: string; revision: number; leaseActive: boolean;
            sourceLayoutId: string; sourceVersion: number; items: unknown;
          }>>(Prisma.sql`
            SELECT "id", "businessId", "outletId", "revision", "sourceLayoutId", "sourceVersion", "items",
                   COALESCE("leaseExpiresAt" > clock_timestamp(), false) AS "leaseActive"
            FROM "TablesCollaborationDraft"
            WHERE "areaId" = ${id}
            FOR UPDATE
          `);
          if (drafts.length > 1 || drafts.some(draft =>
            draft.businessId !== user.businessId || draft.outletId !== outletId)) {
            throw new ConflictException({ code: 'FLOOR_DRAFT_SCOPE_CONFLICT',
              message: 'Floor draft integrity could not be verified. The floor was not deleted.' });
          }
          const draft = drafts[0];
          if (discard && (!draft || draft.id !== discard.draftId || draft.revision !== discard.revision)) {
            throw new ConflictException({ code: 'FLOOR_DRAFT_CHANGED', message: 'The floor draft changed. Refresh and confirm again.' });
          }
          if (draft) {
            if (draft.leaseActive) {
              throw new ConflictException({ code: 'FLOOR_EDITOR_ACTIVE',
                message: 'Finish editing this floor on the other device before deleting it.' });
            }
            if (lockedArea[0].isActive) throw new ConflictException({ code: 'FLOOR_DEACTIVATION_REQUIRED', message: 'Deactivate this floor before deleting its editing draft.', canDeactivate: true });
            const receipts = await tx.tablesCollaborationOperation.count({ where: { draftId: draft.id } });
            if (draft.revision !== 0 || receipts !== 0) {
              if (!discard) throw new ConflictException({ code: 'FLOOR_DRAFT_HAS_EDITS',
                message: 'Deactivate the floor and explicitly confirm discarding its saved draft edits.', canDeactivate: true });
              if (draft.revision < 1 || receipts !== draft.revision) throw new ConflictException({ code: 'FLOOR_DRAFT_INTEGRITY', message: 'Draft receipt integrity could not be verified.' });
              const ranges = await tx.tablesCollaborationOperation.aggregate({ where: { draftId: draft.id }, _min: { revision: true }, _max: { revision: true } });
              if (ranges._min.revision !== 1 || ranges._max.revision !== draft.revision) throw new ConflictException({ code: 'FLOOR_DRAFT_INTEGRITY', message: 'Draft revision history could not be verified.' });
              if (!layouts.some(layout => layout.id === draft.sourceLayoutId && layout.version >= draft.sourceVersion) ||
                  !designOnlyDraft(draft.items, id, draft.sourceLayoutId, draft.sourceVersion)) {
                throw new ConflictException({ code: 'FLOOR_DESIGN_ONLY_REQUIRED', message: 'The floor has an unsupported layout or unverifiable draft data. Keep it deactivated.' });
              }
              // Only explicitly discarded design receipts are removed; operational/audit records are never targeted.
              const deletedReceipts = await tx.tablesCollaborationOperation.deleteMany({ where: { draftId: draft.id } });
              if (deletedReceipts.count !== receipts) throw new ConflictException({ code: 'FLOOR_DRAFT_CHANGED', message: 'Draft receipts changed. Refresh and try again.' });
            } else {
              if (discard) throw new ConflictException({ code: 'FLOOR_DRAFT_CHANGED', message: 'The saved draft changed. Refresh and confirm again.' });
              if (!layouts.some(layout => layout.id === draft.sourceLayoutId && layout.version >= draft.sourceVersion) || !designOnlyDraft(draft.items, id, draft.sourceLayoutId, draft.sourceVersion)) throw new ConflictException({ code: 'FLOOR_DESIGN_ONLY_REQUIRED', message: 'The seed draft could not be verified as design-only.' });
            }
            const removedDraft = await tx.tablesCollaborationDraft.deleteMany({
              where: { id: draft.id, areaId: id, businessId: user.businessId, outletId, revision: draft.revision },
            });
            if (removedDraft.count !== 1) {
              throw new ConflictException({ code: 'FLOOR_DRAFT_CHANGED',
                message: 'The floor draft changed. Refresh and try again.' });
            }
          }

          if (await tx.floorLayout.count({ where: { areaId: id, NOT: { businessId: user.businessId } } })) {
            throw new ConflictException({ code: 'FLOOR_LAYOUT_SCOPE_CONFLICT', message: 'Floor layout scope could not be verified.' });
          }
          await tx.floorLayout.deleteMany({ where: { businessId: user.businessId, areaId: id } });

          const deleted = await tx.floorArea.deleteMany({
            where: {
              id,
              businessId: user.businessId,
              outletId,
            },
          });

          if (deleted.count !== 1) {
            throw new NotFoundException('Floor area not found');
          }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if ((error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') ||
          ((error instanceof Prisma.PrismaClientKnownRequestError ||
            error instanceof Prisma.PrismaClientUnknownRequestError) &&
            error.message.includes('TablesCollaborationDraft_areaId_fkey'))) {
        throw new ConflictException({ code: 'FLOOR_DELETE_CONFLICT',
          message: 'The floor changed while deletion was in progress. Refresh and try again.' });
      }
      throw error;
    }

    return {
      success: true,
      message: 'Floor area deleted successfully',
    };
  }

  private multiFloorJsonObject(value: unknown): Prisma.JsonObject {
    return this.asJsonObject(value) ?? {};
  }

  private normalizeMultiFloorSection(
    value: unknown,
    floorIds: Set<string>,
    index: number,
  ): MultiFloorViewSection | null {
    const raw = this.asJsonObject(value);
    if (!raw) return null;

    const floorAreaId = this.sanitizeString(raw.floorAreaId, '', 120);
    if (!floorAreaId || !floorIds.has(floorAreaId)) return null;

    const viewportMode =
      String(raw.viewportMode || '').toUpperCase() === 'CUSTOM'
        ? 'CUSTOM'
        : 'FIT';

    const width = this.sanitizeNumber(raw.width, 100, { min: 8, max: 100 });
    const height = this.sanitizeNumber(raw.height, 100, { min: 10, max: 100 });
    const x = this.sanitizeNumber(raw.x, 0, { min: 0, max: Math.max(0, 100 - width) });
    const y = this.sanitizeNumber(raw.y, 0, { min: 0, max: Math.max(0, 100 - height) });

    return {
      id: this.sanitizeString(raw.id, `multi-floor-${index + 1}`, 120),
      floorAreaId,
      x,
      y,
      width,
      height,
      viewportMode,
      viewportZoom: this.sanitizeNumber(raw.viewportZoom, 1, { min: 0.25, max: 2.5 }),
      viewportX: this.sanitizeNumber(raw.viewportX, 0, { min: -100, max: 100 }),
      viewportY: this.sanitizeNumber(raw.viewportY, 0, { min: -100, max: 100 }),
    };
  }

  private normalizeMultiFloorSections(
    value: unknown,
    floorIds: Set<string>,
  ): MultiFloorViewSection[] {
    if (!Array.isArray(value)) return [];

    const usedFloorIds = new Set<string>();
    const sections: MultiFloorViewSection[] = [];
    for (let index = 0; index < value.length && sections.length < 8; index += 1) {
      const section = this.normalizeMultiFloorSection(value[index], floorIds, index);
      if (!section || usedFloorIds.has(section.floorAreaId)) continue;
      usedFloorIds.add(section.floorAreaId);
      sections.push(section);
    }
    return sections;
  }

  private assertMultiFloorGeometry(sections: MultiFloorViewSection[]) {
    for (let i = 0; i < sections.length; i += 1) {
      const a = sections[i];
      if (a.x + a.width > 100.0001 || a.y + a.height > 100.0001) {
        throw new BadRequestException('Multi-Floor section exceeds the configuration canvas.');
      }

      for (let j = i + 1; j < sections.length; j += 1) {
        const b = sections[j];
        const overlapX = a.x < b.x + b.width - 0.05 && a.x + a.width > b.x + 0.05;
        const overlapY = a.y < b.y + b.height - 0.05 && a.y + a.height > b.y + 0.05;
        if (overlapX && overlapY) {
          throw new BadRequestException('Multi-Floor sections cannot overlap.');
        }
      }
    }
  }

  async getMultiFloorViewConfig(businessId: string, outletId: string) {
    const floors = await this.prisma.floorArea.findMany({
      where: { businessId, outletId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        description: true,
        sortOrder: true,
        isActive: true,
        canvasSize: true,
        canvasWidth: true,
        canvasHeight: true,
        updatedAt: true,
        _count: { select: { tables: true } },
      },
    });

    const setting = await this.prisma.outletModuleSetting.findFirst({
      where: {
        businessId,
        outletId,
        moduleKey: PlatformModuleKey.TABLES,
      },
      select: {
        config: true,
        updatedAt: true,
        updatedByUserId: true,
        updatedByName: true,
      },
    });

    const root = this.multiFloorJsonObject(setting?.config);
    const raw = this.asJsonObject(root.multiFloorView);
    const floorIds = new Set(floors.map((floor) => floor.id));
    let sections = this.normalizeMultiFloorSections(raw?.sections, floorIds);

    if (sections.length === 0) {
      const firstFloor = floors.find((floor) => floor.isActive) ?? floors[0];
      if (firstFloor) {
        sections = [
          {
            id: 'multi-floor-1',
            floorAreaId: firstFloor.id,
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            viewportMode: 'FIT',
            viewportZoom: 1,
            viewportX: 0,
            viewportY: 0,
          },
        ];
      }
    }

    const config: MultiFloorViewConfig = {
      enabled: raw ? this.sanitizeBoolean(raw.enabled, false) : false,
      version: Math.max(1, Math.round(this.sanitizeNumber(raw?.version, 1, { min: 1, max: 1000000000 }))),
      sections,
      updatedAt:
        this.jsonString(raw?.updatedAt) ?? setting?.updatedAt?.toISOString() ?? null,
      updatedByUserId:
        this.jsonString(raw?.updatedByUserId) ?? setting?.updatedByUserId ?? null,
      updatedByName:
        this.jsonString(raw?.updatedByName) ?? setting?.updatedByName ?? null,
    };

    return {
      ...config,
      maxSections: 8,
      floors: floors.map((floor) => ({
        ...floor,
        updatedAt: floor.updatedAt.toISOString(),
        tableCount: floor._count.tables,
      })),
    };
  }

  async saveMultiFloorViewConfig(
    businessId: string,
    outletId: string,
    payload: Record<string, unknown>,
    actorUserId?: string | null,
    actorName?: string | null,
  ) {
    const current = await this.getMultiFloorViewConfig(businessId, outletId);
    const expectedVersion = Number(payload.expectedVersion);
    if (
      Number.isFinite(expectedVersion) &&
      expectedVersion > 0 &&
      expectedVersion !== current.version
    ) {
      throw new ConflictException({
        code: 'MULTI_FLOOR_CONFIG_VERSION_CONFLICT',
        message: 'Multi-Floor configuration changed elsewhere. Reload the latest configuration before saving.',
        expectedVersion,
        currentVersion: current.version,
      });
    }

    const floorIds = new Set(current.floors.map((floor) => floor.id));
    const sections = this.normalizeMultiFloorSections(
      payload.sections ?? current.sections,
      floorIds,
    );
    const enabled = this.sanitizeBoolean(payload.enabled, current.enabled);

    if (sections.length > 8) {
      throw new BadRequestException('A maximum of 8 floors can be displayed in Multi-Floor View.');
    }
    if (enabled && sections.length < 1) {
      throw new BadRequestException('At least one floor is required before Multi-Floor View can be enabled.');
    }

    this.assertMultiFloorGeometry(sections);

    const setting = await this.prisma.outletModuleSetting.findFirst({
      where: {
        businessId,
        outletId,
        moduleKey: PlatformModuleKey.TABLES,
      },
      select: { config: true },
    });
    const root = this.multiFloorJsonObject(setting?.config);
    const nextVersion = current.version + 1;
    const now = new Date().toISOString();
    const nextMultiFloor: Prisma.JsonObject = {
      enabled,
      version: nextVersion,
      sections: sections as unknown as Prisma.JsonArray,
      updatedAt: now,
      updatedByUserId: actorUserId ?? null,
      updatedByName: actorName ?? null,
    };
    const nextRoot: Prisma.JsonObject = {
      ...root,
      multiFloorView: nextMultiFloor,
    };

    await this.prisma.outletModuleSetting.upsert({
      where: {
        outletId_moduleKey: {
          outletId,
          moduleKey: PlatformModuleKey.TABLES,
        },
      },
      update: {
        config: nextRoot,
        updatedByUserId: actorUserId ?? null,
        updatedByName: actorName ?? null,
      },
      create: {
        businessId,
        outletId,
        moduleKey: PlatformModuleKey.TABLES,
        config: nextRoot,
        updatedByUserId: actorUserId ?? null,
        updatedByName: actorName ?? null,
      },
    });

    return this.getMultiFloorViewConfig(businessId, outletId);
  }
  async getFloorLayout(businessId: string, outletId: string, areaId?: string, reader: Prisma.TransactionClient = this.prisma) {
    const area = await this.assertArea(businessId, outletId, areaId, reader);

    const layout = await reader.floorLayout.findFirst({
      where: { businessId, areaId: area.id, isActive: true },
      orderBy: { updatedAt: 'desc' },
    });

    const layoutJson = this.normalizeFloorLayoutJson(layout?.layoutJson, area);

    if (layout) {
      return {
        ...layout,
        canvasType: layout.canvasType ?? area.canvasSize,
        canvasWidth: layoutJson.canvas.width,
        canvasHeight: layoutJson.canvas.height,
        area,
        layoutJson,
        layoutObjects: layoutJson.objects,
      };
    }

    return {
      id: null,
      businessId,
      areaId: area.id,
      canvasType: area.canvasSize,
      canvasWidth: layoutJson.canvas.width,
      canvasHeight: layoutJson.canvas.height,
      layoutJson,
      layoutObjects: layoutJson.objects,
      version: 1,
      isActive: true,
      area,
    };
  }

  // A remote editor receives layout and table identities from one MVCC snapshot.
  // Do not hold the transaction open while awaiting a revision notification.
  async getCommittedEditorSnapshot(businessId: string, outletId: string, areaId: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const layout = await this.getFloorLayout(businessId, outletId, areaId, tx);
      const tables = await tx.restaurantTable.findMany({
        where: { businessId, outletId, areaId: layout.areaId },
        orderBy: { createdAt: 'asc' },
        select: this.tableSelect(),
      });
      return { layout, tables };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  }

  async getFloorLayoutRevision(businessId: string, outletId: string, areaId?: string) {
    const area = await this.assertArea(businessId, outletId, areaId);
    const layout = await this.prisma.floorLayout.findFirst({
      where: { businessId, areaId: area.id, isActive: true },
      orderBy: { updatedAt: 'desc' },
      select: {
        id: true,
        version: true,
        updatedAt: true,
        isActive: true,
      },
    });

    return {
      areaId: area.id,
      layoutId: layout?.id ?? null,
      version: layout?.version ?? 1,
      updatedAt: (layout?.updatedAt ?? area.updatedAt).toISOString(),
      isActive: layout?.isActive ?? true,
    };
  }

  private async applyFloorLayoutTablePatches(
    tx: Prisma.TransactionClient,
    businessId: string,
    outletId: string,
    areaId: string,
    patches: NonNullable<UpdateFloorLayoutDto['tablePatches']>,
  ) {
    if (!Array.isArray(patches) || patches.length > 1000) {
      throw new BadRequestException('Invalid table changes');
    }
    if (patches.length === 0) return;

    const byId = new Map<string, (typeof patches)[number]>();
    const patchFields = ['name', 'seats', 'capacity', 'shape', 'x', 'y', 'width', 'height', 'rotation', 'opacity'] as const;
    for (const patch of patches) {
      if (!patch || typeof patch.id !== 'string' || !patch.id.trim() || byId.has(patch.id)) {
        throw new BadRequestException('Invalid or duplicate table identity');
      }
      // UpdateTableDto accepts optional nulls; explicitly reject those in the atomic path.
      if (patchFields.some((field) => patch[field] === null)) {
        throw new BadRequestException('Table changes cannot contain null values');
      }
      if (patch.name !== undefined && !patch.name.trim()) {
        throw new BadRequestException('Every table needs a name');
      }
      byId.set(patch.id, patch);
    }

    const scope = { businessId, outletId, areaId };
    // Geometry/appearance patches need only their own scoped identities. A
    // rename still reads all floor names to enforce the final uniqueness rule.
    const renaming = patches.some((patch) => patch.name !== undefined);
    const tables = await tx.restaurantTable.findMany({
      where: renaming ? scope : { ...scope, id: { in: [...byId.keys()] } },
      select: { id: true, name: true },
    });
    const currentIds = new Set(tables.map((table) => table.id));
    if (patches.some((patch) => !currentIds.has(patch.id))) {
      throw new ConflictException('A table is no longer available on this floor. No changes were saved.');
    }

    // Validate the final names, allowing a coordinated rename within a single save.
    // Existing unrelated duplicate names do not prevent a geometry-only save.
    const nameCounts = new Map<string, number>();
    for (const table of tables) {
      const key = (byId.get(table.id)?.name ?? table.name).trim().toLowerCase();
      nameCounts.set(key, (nameCounts.get(key) ?? 0) + 1);
    }
    for (const patch of patches) {
      if (patch.name !== undefined && (nameCounts.get(patch.name.trim().toLowerCase()) ?? 0) > 1) {
        throw new ConflictException('Table name already exists in this floor area');
      }
    }

    for (const patch of patches) {
      const data = {
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.seats !== undefined ? { seats: patch.seats, capacity: patch.seats } : {}),
        ...(patch.capacity !== undefined ? { capacity: patch.capacity } : {}),
        ...(patch.shape !== undefined ? { shape: patch.shape } : {}),
        ...(patch.x !== undefined ? { x: patch.x } : {}),
        ...(patch.y !== undefined ? { y: patch.y } : {}),
        ...(patch.width !== undefined ? { width: patch.width } : {}),
        ...(patch.height !== undefined ? { height: patch.height } : {}),
        ...(patch.rotation !== undefined ? { rotation: patch.rotation } : {}),
        ...(patch.opacity !== undefined ? { opacity: patch.opacity } : {}),
      };
      if (Object.keys(data).length === 0) continue;
      const result = await tx.restaurantTable.updateMany({ where: { ...scope, id: patch.id }, data });
      if (result.count !== 1) {
        throw new ConflictException('A table changed while saving. No changes were saved.');
      }
    }
  }

  async saveFloorLayout(businessId: string, outletId: string, areaId: string, dto: UpdateFloorLayoutDto) {
    try {
      return await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
        const area = await tx.floorArea.findFirst({
          where: { id: areaId, businessId, outletId },
        });
        if (!area) {
          throw new ForbiddenException('You do not have access to this floor area');
        }
        await this.assertNoNativeDesignDraft(tx, businessId, outletId, areaId);
        const existing = await tx.floorLayout.findFirst({
          where: { businessId, areaId: area.id, isActive: true },
          orderBy: { updatedAt: 'desc' },
        });
        // The expected revision must describe the layout the editor actually opened.
        // Check it inside the existing serializable transaction, before any writes.
        if (typeof dto.expectedLayoutId !== 'string' || dto.expectedLayoutId.length > 120 ||
            !Number.isInteger(dto.expectedVersion) || dto.expectedVersion < 0 || dto.expectedVersion > 2147483647 ||
            (dto.expectedLayoutId === '') !== (dto.expectedVersion === 0)) {
          throw new BadRequestException('Open the latest floor layout before saving.');
        }
        if (dto.expectedLayoutId !== (existing?.id ?? '') || dto.expectedVersion !== (existing?.version ?? 0)) {
          throw new ConflictException('This floor has newer saved changes. Your edits are still open; nothing was overwritten.');
        }
        const normalizedLayoutJson = this.normalizeFloorLayoutJson(dto.layoutJson ?? existing?.layoutJson, area, {
          canvasWidth: dto.canvasWidth,
          canvasHeight: dto.canvasHeight,
          canvasType: dto.canvasType,
        });

        if (dto.tablePatches !== undefined) {
          if (!dto.layoutJson || typeof dto.layoutJson !== 'object' || Array.isArray(dto.layoutJson) || dto.isActive === false) {
            throw new BadRequestException('Table changes require an active floor layout');
          }
          await this.applyFloorLayoutTablePatches(tx, businessId, outletId, area.id, dto.tablePatches);
        }

        const areaUpdate: Prisma.FloorAreaUpdateInput = {
          canvasSize: dto.canvasType ?? area.canvasSize,
          canvasWidth: normalizedLayoutJson.canvas.width,
          canvasHeight: normalizedLayoutJson.canvas.height,
          layoutObjects: this.toJson(normalizedLayoutJson.objects),
        };

        await tx.floorArea.update({
          where: { id: area.id },
          data: areaUpdate,
        });

        if (existing) {
          const updated = await tx.floorLayout.update({
            where: { id: existing.id },
            data: {
              canvasType: dto.canvasType ?? existing.canvasType ?? area.canvasSize,
              canvasWidth: normalizedLayoutJson.canvas.width,
              canvasHeight: normalizedLayoutJson.canvas.height,
              layoutJson: this.toJson(normalizedLayoutJson),
              version: { increment: 1 },
              isActive: dto.isActive ?? true,
            },
          });

          return {
            ...updated,
            layoutJson: normalizedLayoutJson,
            layoutObjects: normalizedLayoutJson.objects,
          };
        }

        const created = await tx.floorLayout.create({
          data: {
            businessId,
            areaId: area.id,
            canvasType: dto.canvasType ?? area.canvasSize,
            canvasWidth: normalizedLayoutJson.canvas.width,
            canvasHeight: normalizedLayoutJson.canvas.height,
            layoutJson: this.toJson(normalizedLayoutJson),
            isActive: dto.isActive ?? true,
          },
        });

        return {
          ...created,
          layoutJson: normalizedLayoutJson,
          layoutObjects: normalizedLayoutJson.objects,
        };
      }, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        timeout: 20000,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2034') {
        throw new ConflictException('The floor changed while saving. Your changes are still in the editor. Please try again.');
      }
      throw error;
    }
  }

  async listFloorObjects(businessId: string, outletId: string, areaId: string) {
    const area = await this.assertArea(businessId, outletId, areaId);
    return this.objectsFromJson(area.layoutObjects);
  }

  async createFloorObject(businessId: string, outletId: string, areaId: string, dto: CreateFloorObjectDto) {
    return this.runSerializableTableLifecycle(async (tx) => {
      const current = await this.readLegacyFloorObjectState(tx, businessId, outletId, areaId);
      const { area, objects } = current;
      const now = new Date().toISOString();

      const object: FloorObject = {
        id: randomUUID(),
        type: dto.type,
        label: dto.label,
        x: dto.x ?? 120,
        y: dto.y ?? 120,
        width: dto.width ?? 160,
        height: dto.height ?? 80,
        rotation: dto.rotation ?? 0,
        opacity: dto.opacity ?? 100,
        zIndex: dto.zIndex ?? objects.length + 1,
        locked: dto.locked ?? false,
        style: dto.style,
        metadata: dto.metadata,
        createdAt: now,
        updatedAt: now,
      };

      const nextObjects = [...objects, object];

      await tx.floorArea.update({
        where: { id: area.id },
        data: { layoutObjects: this.toJson(nextObjects) },
      });
      await this.syncFloorAreaLayoutRevision(tx, businessId, current, area, { objects: nextObjects });

      return object;
    });
  }

  async updateFloorObject(
    businessId: string,
    outletId: string,
    areaId: string,
    objectId: string,
    dto: UpdateFloorObjectDto,
  ) {
    return this.runSerializableTableLifecycle(async (tx) => {
      const current = await this.readLegacyFloorObjectState(tx, businessId, outletId, areaId);
      const { area, objects } = current;
      const index = objects.findIndex((item) => item.id === objectId);

      if (index < 0) {
        throw new NotFoundException('Floor object not found');
      }

      const updated: FloorObject = {
        ...objects[index],
        ...(dto.type !== undefined ? { type: dto.type } : {}),
        ...(dto.label !== undefined ? { label: dto.label } : {}),
        ...(dto.x !== undefined ? { x: dto.x } : {}),
        ...(dto.y !== undefined ? { y: dto.y } : {}),
        ...(dto.width !== undefined ? { width: dto.width } : {}),
        ...(dto.height !== undefined ? { height: dto.height } : {}),
        ...(dto.rotation !== undefined ? { rotation: dto.rotation } : {}),
        ...(dto.opacity !== undefined ? { opacity: dto.opacity } : {}),
        ...(dto.zIndex !== undefined ? { zIndex: dto.zIndex } : {}),
        ...(dto.locked !== undefined ? { locked: dto.locked } : {}),
        ...(dto.style !== undefined ? { style: dto.style } : {}),
        ...(dto.metadata !== undefined ? { metadata: dto.metadata } : {}),
        updatedAt: new Date().toISOString(),
      };

      const nextObjects = [...objects];
      nextObjects[index] = updated;

      await tx.floorArea.update({
        where: { id: area.id },
        data: { layoutObjects: this.toJson(nextObjects) },
      });
      await this.syncFloorAreaLayoutRevision(tx, businessId, current, area, { objects: nextObjects });

      return updated;
    });
  }

  async deleteFloorObject(businessId: string, outletId: string, areaId: string, objectId: string) {
    return this.runSerializableTableLifecycle(async (tx) => {
      const current = await this.readLegacyFloorObjectState(tx, businessId, outletId, areaId);
      const { area, objects } = current;
      const nextObjects = objects.filter((item) => item.id !== objectId);

      if (nextObjects.length === objects.length) {
        throw new NotFoundException('Floor object not found');
      }

      await tx.floorArea.update({
        where: { id: area.id },
        data: { layoutObjects: this.toJson(nextObjects) },
      });
      await this.syncFloorAreaLayoutRevision(tx, businessId, current, area, { objects: nextObjects });

      return {
        success: true,
        message: 'Floor object deleted successfully',
      };
    });
  }

  private async buildLiveStatuses(businessId: string, outletId: string, areaId?: string) {
    if (areaId) await this.assertArea(businessId, outletId, areaId);

    const tables = await this.prisma.restaurantTable.findMany({
      where: {
        businessId,
        outletId,
        ...(areaId ? { areaId } : { areaId: { not: null } }),
      },
      orderBy: { createdAt: 'asc' },
      select: this.tableSelect(),
    });

    const tableIds = tables.map((table) => table.id);
    if (tableIds.length === 0) {
      return [];
    }

    const openBusinessDays = await this.prisma.businessDay.findMany({
      where: { businessId, outletId, status: BusinessDayStatus.OPEN },
      select: { id: true },
      orderBy: { openedAt: 'desc' },
    });
    const openBusinessDayIds = openBusinessDays.map((day) => day.id);

    const [reservations, orders] = await Promise.all([
      this.prisma.tableReservation.findMany({
        where: {
          businessId,
          tableId: { in: tableIds },
          status: {
            in: ['RESERVED', 'SEATED'],
          },
        },
        orderBy: [{ reservedAt: 'asc' }, { createdAt: 'asc' }],
      }),
      openBusinessDayIds.length > 0
        ? this.prisma.order.findMany({
            where: {
              businessId,
              tableId: { in: tableIds },
              businessDayId: { in: openBusinessDayIds },
              status: {
                in: [
                  OrderStatus.OPEN,
                  OrderStatus.SENT_TO_KITCHEN,
                  OrderStatus.BILLED,
                  OrderStatus.SETTLED,
                ],
              },
            },
            orderBy: { createdAt: 'asc' },
            include: {
              items: true,
              productionTickets: {
                orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                select: {
                  status: true,
                  items: {
                    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
                    select: { id: true, orderItemId: true, status: true, quantity: true },
                  },
                },
              },
              taxInvoice: {
                select: {
                  id: true,
                  invoiceNumber: true,
                  invoiceCode: true,
                  grandTotal: true,
                  status: true,
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    // One scoped batch of lifecycle evidence, not a query per table or a second browser request.
    const operationalOrders = orders.filter(isLiveServiceOrder);
    const serviceOrderIds = orders.filter((order) => order.orderOrigin === 'POS' && order.businessDayId === openBusinessDayIds[0] && order.productionTickets.some(
      (ticket) => ticket.status !== 'CANCELLED' && ticket.items.some((item) => item.status === 'COMPLETED'),
    )).map((order) => order.id);
    const serviceEvents = serviceOrderIds.length > 0
      ? await this.prisma.orderLifecycleLog.findMany({
          where: { businessId, orderId: { in: serviceOrderIds }, action: { in: LIVE_SERVICE_ACTIONS } },
          select: { orderId: true, action: true, metadata: true },
        })
      : [];
    const pendingByTable = deriveLiveServicePending(orders, serviceEvents, openBusinessDayIds[0]);
    const operationalTableIds = new Set(operationalOrders.map((order) => order.tableId));

    const reservedReservationByTable = new Map<string, (typeof reservations)[number]>();
    const seatedReservationByTable = new Map<string, (typeof reservations)[number]>();

    for (const reservation of reservations) {
      if (
        reservation.status === 'RESERVED' &&
        !reservedReservationByTable.has(reservation.tableId)
      ) {
        reservedReservationByTable.set(reservation.tableId, reservation);
      }

      if (
        reservation.status === 'SEATED' &&
        !seatedReservationByTable.has(reservation.tableId)
      ) {
        seatedReservationByTable.set(reservation.tableId, reservation);
      }
    }

    const ordersByTable = new Map<string, typeof orders>();
    for (const order of orders) {
      if (!order.tableId) continue;
      const list = ordersByTable.get(order.tableId) ?? [];
      list.push(order);
      ordersByTable.set(order.tableId, list);
    }

    return tables.map((table) => {
      const tableOrders = ordersByTable.get(table.id) ?? [];
      const billedOrder = tableOrders.find((order) => order.status === OrderStatus.BILLED);
      const settledOrder = tableOrders.find((order) => order.status === OrderStatus.SETTLED);

      // A draft is saved work, not an occupied/in-service table. It is only a
      // genuine draft when there is positive pending evidence and production
      // has never started for that order. Once production history exists, the
      // order must never regress back to Draft.
      const draftOrder = tableOrders.find((order) => {
        if (order.status !== OrderStatus.OPEN || order.isHeld) return false;
        if (order.productionTickets.length > 0) return false;
        return order.items.some(
          (item) =>
            item.status === OrderItemStatus.PENDING &&
            Number(item.quantity || 0) > 0,
        );
      });

      const occupiedOrder = tableOrders.find((order) => {
        const activeItems = order.items.filter(
          (item) =>
            item.status !== OrderItemStatus.CANCELLED &&
            Number(item.quantity || 0) > 0,
        );
        if (activeItems.length === 0) {
          return false;
        }

        const hasProductionHistory = order.productionTickets.length > 0;
        const hasLiveProduction = order.productionTickets.some(
          (ticket) =>
            ticket.status === ProductionTicketStatus.PENDING ||
            ticket.status === ProductionTicketStatus.PRINTED ||
            ticket.status === ProductionTicketStatus.IN_PROGRESS,
        );
        const hasSentActiveItem = activeItems.some(
          (item) => item.status === OrderItemStatus.SENT,
        );

        return (
          order.status === OrderStatus.SENT_TO_KITCHEN ||
          (order.status === OrderStatus.OPEN &&
            (hasSentActiveItem || hasProductionHistory)) ||
          (order.status === OrderStatus.SETTLED && hasLiveProduction) ||
          hasSentActiveItem
        );
      });
      const reservedReservation = reservedReservationByTable.get(table.id);
      const seatedReservation = seatedReservationByTable.get(table.id);
      const reservation = reservedReservation ?? seatedReservation;

      let status: SoftzenoTableStatus = 'FREE';
      const seatedOrder = seatedReservation && this.normalizeStatus(table.status) === 'OCCUPIED'
        ? tableOrders.find((order) => order.status === OrderStatus.OPEN && !order.isHeld)
        : undefined;
      const activeOrder = billedOrder ?? occupiedOrder ?? (seatedReservation ? settledOrder ?? seatedOrder ?? draftOrder : draftOrder ?? settledOrder);

      if (billedOrder) {
        status = 'BILLED';
      } else if (occupiedOrder) {
        status = 'OCCUPIED';
      } else if (
        seatedReservation &&
        this.normalizeStatus(table.status) === 'OCCUPIED'
      ) {
        status = 'OCCUPIED';
      } else if (
        reservedReservation ||
        this.normalizeStatus(table.status) === 'RESERVED'
      ) {
        status = 'RESERVED';
      }

      const activeItems = activeOrder?.items.filter((item) => item.status !== OrderItemStatus.CANCELLED) ?? [];
      const runningAmount = activeItems.reduce(
        (sum, item) => sum + this.decimalToNumber(item.totalPrice),
        0,
      );
      const workspaceStatus: SoftzenoWorkspaceStatus = billedOrder
        ? 'BILLED'
        : settledOrder
          ? 'SETTLED'
          : draftOrder && !seatedReservation
            ? 'DRAFT'
            : status;
      const pendingQuantity = pendingByTable.get(table.id) ?? 0;
      const operationalStatus = resolveLiveOperationalStatus(status, workspaceStatus, pendingQuantity, operationalTableIds.has(table.id));
      const commercialStatus = billedOrder
        ? 'BILLED'
        : settledOrder
          ? 'SETTLED'
          : occupiedOrder
            ? 'OPEN'
            : null;

      return {
        tableId: table.id,
        id: table.id,
        businessId: table.businessId,
        areaId: table.areaId,
        areaName: table.area?.name ?? null,
        tableName: table.name,
        name: table.name,
        capacity: table.capacity,
        seats: table.seats,
        shape: table.shape,
        x: table.x,
        y: table.y,
        width: table.width,
        height: table.height,
        rotation: table.rotation,
        opacity: table.opacity,
        status,
        displayStatus: this.displayStatus(status),
        // Additive read-only fields; legacy status/workspace/counts stay intact.
        pendingQuantity,
        operationalStatus,
        workspaceStatus,
        workspaceDisplayStatus:
          workspaceStatus === 'SETTLED'
            ? 'Settled'
            : workspaceStatus === 'DRAFT'
              ? 'Draft'
              : this.displayStatus(workspaceStatus),
        workspaceColor:
          workspaceStatus === 'FREE' || workspaceStatus === 'DRAFT'
            ? 'green'
            : workspaceStatus === 'OCCUPIED'
              ? 'red'
              : workspaceStatus === 'RESERVED'
                ? 'yellow'
                : 'blue',
        commercialStatus,
        financiallySettled: Boolean(settledOrder),
        finalInvoiceLocked: Boolean(billedOrder || settledOrder),
        orderStatus: activeOrder?.status ?? null,
        color: status === 'FREE' ? 'green' : status === 'OCCUPIED' ? 'red' : status === 'RESERVED' ? 'yellow' : 'blue',
        activeOrderId: activeOrder?.id ?? null,
        orderNumber: activeOrder?.orderNumber ?? null,
        billId: billedOrder?.taxInvoice?.id ?? null,
        invoiceCode: billedOrder?.taxInvoice?.invoiceCode ?? null,
        reservationId: reservation?.id ?? null,
        reservationStatus: reservation?.status ?? null,
        reservedAt: reservation?.reservedAt ?? null,
        reservationCustomerName: reservation?.customerName ?? null,
        reservationGuests: reservation?.guests ?? null,
        runningAmount,
        waiterName: null,
        orderAgeMinutes: activeOrder
          ? Math.max(0, Math.floor((Date.now() - activeOrder.createdAt.getTime()) / 60000))
          : null,
        storedStatus: table.status,
        updatedAt: table.updatedAt,
      };
    });
  }

  async getLiveStatuses(businessId: string, outletId: string, areaId?: string) {
    const tables = await this.buildLiveStatuses(businessId, outletId, areaId);

    const counts = tables.reduce(
      (acc, table) => {
        acc[table.status] += 1;
        return acc;
      },
      { FREE: 0, OCCUPIED: 0, RESERVED: 0, BILLED: 0 } as Record<SoftzenoTableStatus, number>,
    );

    const workspaceCounts = tables.reduce(
      (acc, table) => {
        acc[table.workspaceStatus] += 1;
        return acc;
      },
      { FREE: 0, DRAFT: 0, OCCUPIED: 0, RESERVED: 0, BILLED: 0, SETTLED: 0 } as Record<SoftzenoWorkspaceStatus, number>,
    );

    return {
      counts,
      workspaceCounts,
      tables,
    };
  }

  async getTableStatus(businessId: string, outletId: string, tableId: string) {
    const table = await this.prisma.restaurantTable.findFirst({
      where: { id: tableId, businessId, outletId, areaId: { not: null } },
      select: { areaId: true },
    });

    if (!table) {
      throw new NotFoundException('Table not found');
    }

    const statuses = await this.buildLiveStatuses(businessId, outletId, table.areaId ?? undefined);
    const status = statuses.find((item) => item.tableId === tableId);

    if (!status) {
      throw new NotFoundException('Table status not found');
    }

    return status;
  }

  async updateTableStatus(
    businessId: string,
    outletId: string,
    tableId: string,
    status?: string,
  ) {
    const current = await this.getTableStatus(businessId, outletId, tableId);
    const requested = this.normalizeStatus(status);

    if (requested !== current.status) {
      throw new ConflictException({
        code: 'TABLE_STATUS_SYSTEM_MANAGED',
        requestedStatus: requested,
        currentStatus: current.status,
        message:
          'Table status is managed by orders, billing, reservations, and the governed clear workflow. Direct operational status changes are not allowed.',
      });
    }

    return current;
  }

  async reserveTable(
    businessId: string,
    outletId: string,
    tableId: string,
    dto: CreateTableReservationDto,
  ) {
    return this.tableReservationsService.createForTable(
      businessId,
      outletId,
      tableId,
      dto,
    );
  }

  async unreserveTable(businessId: string, outletId: string, tableId: string) {
    await this.tableReservationsService.cancelActiveForTable(
      businessId,
      outletId,
      tableId,
    );

    return this.getTableStatus(businessId, outletId, tableId);
  }

  async clearTable(businessId: string, outletId: string, tableId: string) {
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await this.acquireTableOperationalLock(tx, businessId, tableId);

      const table = await tx.restaurantTable.findFirst({
        where: {
          id: tableId,
          businessId,
          outletId,
          areaId: {
            not: null,
          },
        },
        select: {
          id: true,
          name: true,
        },
      });

      if (!table) {
        throw new NotFoundException('Table not found');
      }

      const openBusinessDays = await tx.businessDay.findMany({
        where: {
          businessId,
          outletId,
          status: BusinessDayStatus.OPEN,
        },
        select: {
          id: true,
        },
      });

      const openBusinessDayIds = openBusinessDays.map((day) => day.id);

      const [activeOrder, activeReservation] = await Promise.all([
        openBusinessDayIds.length > 0
          ? tx.order.findFirst({
              where: {
                businessId,
                tableId,
                businessDayId: {
                  in: openBusinessDayIds,
                },
                OR: [
                  {
                    status: OrderStatus.BILLED,
                  },
                  {
                    status: OrderStatus.SENT_TO_KITCHEN,
                    items: {
                      some: {
                        status: {
                          not: OrderItemStatus.CANCELLED,
                        },
                        quantity: { gt: 0 },
                      },
                    },
                  },
                  {
                    status: OrderStatus.OPEN,
                    items: {
                      some: {
                        status: {
                          not: OrderItemStatus.CANCELLED,
                        },
                        quantity: { gt: 0 },
                      },
                    },
                  },
                ],
              },
              select: {
                id: true,
                orderNumber: true,
                status: true,
              },
            })
          : Promise.resolve(null),
        tx.tableReservation.findFirst({
          where: {
            businessId,
            tableId,
            status: 'RESERVED',
          },
          select: {
            id: true,
            customerName: true,
          },
        }),
      ]);

      if (activeOrder) {
        throw new ConflictException({
          code: 'TABLE_CLEAR_ACTIVE_ORDER',
          orderId: activeOrder.id,
          orderNumber: activeOrder.orderNumber,
          orderStatus: activeOrder.status,
          message:
            'Running or billed order exists. Void, settle, complete, or transfer the order before clearing this table.',
        });
      }

      if (activeReservation) {
        throw new ConflictException({
          code: 'TABLE_CLEAR_ACTIVE_RESERVATION',
          reservationId: activeReservation.id,
          message:
            'An active reservation exists. Cancel the reservation before clearing this table.',
        });
      }

      await tx.restaurantTable.update({
        where: {
          id: tableId,
        },
        data: {
          status: 'Free',
        },
      });
    });

    return this.getTableStatus(businessId, outletId, tableId);
  }
}
