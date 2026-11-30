import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';

type InventoryRealtimeWaiter = {
  since: string;
  settled: boolean;
  timeout: ReturnType<typeof setTimeout> | null;
  resolve: (payload: InventoryRealtimeChange) => void;
};

export type InventoryRealtimeChange = {
  changed: boolean;
  version: string;
  generatedAt: string;
  source: 'DATABASE_COMMIT_FINGERPRINT';
};

@Injectable()
export class InventoryRealtimeService {
  // INV_E2C_R3A_R2B_R2_R2_INVENTORY_REALTIME_STATE_AUTHORITY
  // INV_E2C_R3A_R2B_R3_TIME_DRIVEN_EXPIRY_CLOCK
  private readonly waiters = new Map<
    string,
    Set<InventoryRealtimeWaiter>
  >();
  private readonly activePollers = new Set<string>();

  private readonly pollIntervalMs = 800;
  private readonly heartbeatMs = 25000;

  constructor(private readonly prisma: PrismaService) {}

  private timestamp(value: Date | null | undefined) {
    return value instanceof Date ? value.toISOString() : '-';
  }

  private rowVersion(
    row: { id: string; createdAt?: Date | null; updatedAt?: Date | null } | null,
  ) {
    if (!row) return '-';
    return `${row.id}:${this.timestamp(row.updatedAt || row.createdAt)}`;
  }

  private inventoryDayVersion(reference = new Date()) {
    const year = reference.getFullYear();
    const month = String(reference.getMonth() + 1).padStart(2, '0');
    const day = String(reference.getDate()).padStart(2, '0');
    return `DAY:${year}-${month}-${day}`;
  }

  private async committedVersion(businessId: string) {
    const [
      audit,
      reservation,
      movement,
      countLine,
      item,
      outletSetting,
      quarantine,
      expiryCorrection,
      outletTransfer,
    ] = await Promise.all([
        this.prisma.inventoryAuditEvent.findFirst({
          where: { businessId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, createdAt: true },
        }),
        this.prisma.inventoryStockReservation.findFirst({
          where: { businessId },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, updatedAt: true },
        }),
        this.prisma.inventoryStockMovement.findFirst({
          where: { businessId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, createdAt: true },
        }),
        this.prisma.inventoryStockCountLine.findFirst({
          where: { businessId },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, updatedAt: true },
        }),
        this.prisma.inventoryItem.findFirst({
          where: { businessId },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, updatedAt: true },
        }),
        this.prisma.inventoryItemOutletSetting.findFirst({
          where: { businessId },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, updatedAt: true },
        }),
        this.prisma.inventoryQuarantineHold.findFirst({
          where: { businessId },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, updatedAt: true },
        }),
        this.prisma.inventoryBatchExpiryCorrection.findFirst({
          where: { businessId },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, createdAt: true },
        }),
        this.prisma.inventoryInterOutletTransfer.findFirst({
          where: { businessId },
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          select: { id: true, updatedAt: true },
        }),
      ]);

    return [
      this.rowVersion(audit),
      this.rowVersion(reservation),
      this.rowVersion(movement),
      this.rowVersion(countLine),
      this.rowVersion(item),
      this.rowVersion(outletSetting),
      this.rowVersion(quarantine),
      this.rowVersion(expiryCorrection),
      this.rowVersion(outletTransfer),
      this.inventoryDayVersion(),
    ].join('|');
  }

  private response(
    changed: boolean,
    version: string,
  ): InventoryRealtimeChange {
    return {
      changed,
      version,
      generatedAt: new Date().toISOString(),
      source: 'DATABASE_COMMIT_FINGERPRINT',
    };
  }

  private removeWaiter(
    businessId: string,
    waiter: InventoryRealtimeWaiter,
  ) {
    const set = this.waiters.get(businessId);
    if (!set) return;
    set.delete(waiter);
    if (set.size === 0) {
      this.waiters.delete(businessId);
    }
  }

  private settleWaiter(
    businessId: string,
    waiter: InventoryRealtimeWaiter,
    payload: InventoryRealtimeChange,
  ) {
    if (waiter.settled) return;
    waiter.settled = true;
    if (waiter.timeout) {
      clearTimeout(waiter.timeout);
      waiter.timeout = null;
    }
    this.removeWaiter(businessId, waiter);
    waiter.resolve(payload);
  }

  private delay(ms: number) {
    return new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  private ensurePoller(businessId: string) {
    if (this.activePollers.has(businessId)) return;
    this.activePollers.add(businessId);

    void (async () => {
      try {
        while ((this.waiters.get(businessId)?.size || 0) > 0) {
          await this.delay(this.pollIntervalMs);

          const waiting = this.waiters.get(businessId);
          if (!waiting || waiting.size === 0) break;

          let current: string;
          try {
            current = await this.committedVersion(businessId);
          } catch {
            // A transient DB read failure must not terminate the live channel.
            continue;
          }

          for (const waiter of Array.from(waiting)) {
            if (waiter.since !== current) {
              this.settleWaiter(
                businessId,
                waiter,
                this.response(true, current),
              );
            }
          }
        }
      } finally {
        this.activePollers.delete(businessId);
        if ((this.waiters.get(businessId)?.size || 0) > 0) {
          this.ensurePoller(businessId);
        }
      }
    })();
  }

  async waitForChange(
    businessId: string,
    since?: string,
  ): Promise<InventoryRealtimeChange> {
    const knownVersion = String(since || '').trim().slice(0, 2000);
    const current = await this.committedVersion(businessId);

    // First subscription establishes a cursor without forcing a duplicate
    // refresh. The client has already loaded authoritative Inventory state.
    if (!knownVersion) {
      return this.response(false, current);
    }

    // This also reconciles cleanly after a backend restart because the
    // committed fingerprint will differ from the previous process cursor.
    if (knownVersion !== current) {
      return this.response(true, current);
    }

    return new Promise<InventoryRealtimeChange>((resolve) => {
      const waiter: InventoryRealtimeWaiter = {
        since: knownVersion,
        settled: false,
        timeout: null,
        resolve,
      };

      const set =
        this.waiters.get(businessId) ||
        new Set<InventoryRealtimeWaiter>();
      set.add(waiter);
      this.waiters.set(businessId, set);

      waiter.timeout = setTimeout(() => {
        void this.committedVersion(businessId)
          .then((latest) => {
            this.settleWaiter(
              businessId,
              waiter,
              this.response(latest !== knownVersion, latest),
            );
          })
          .catch(() => {
            // Return a heartbeat with the known cursor. The browser will
            // immediately establish another authenticated long-poll request.
            this.settleWaiter(
              businessId,
              waiter,
              this.response(false, knownVersion),
            );
          });
      }, this.heartbeatMs);

      this.ensurePoller(businessId);
    });
  }
}
