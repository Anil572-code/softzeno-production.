import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { AccountingEventStatus, Prisma } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import { AccountingEventActorContext } from "../contracts/accounting-event-acceptance.contract";

@Injectable()
export class AccountingEventLifecycleService {
  constructor(private readonly prisma: PrismaService) {}

  async markFailed(
    businessId: string,
    recordId: string,
    failureCode: string,
    failureMessage: string,
    actor: AccountingEventActorContext = {},
  ): Promise<void> {
    const code = failureCode.trim();
    const message = failureMessage.trim();
    if (!code || !message) throw new ConflictException("Failure code and message are required.");

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const event = await this.requireEvent(tx, businessId, recordId);
      if (event.status === AccountingEventStatus.POSTED || event.status === AccountingEventStatus.REVERSED) {
        throw new ConflictException("Posted/reversed accounting events cannot be marked failed.");
      }
      const updated = await tx.accountingEvent.updateMany({
        where: { id: recordId, businessId, status: event.status },
        data: {
          status: AccountingEventStatus.FAILED,
          failureCode: code.slice(0, 120),
          failureMessage: message.slice(0, 2000),
        },
      });
      if (updated.count !== 1) {
        throw new ConflictException("Accounting event status changed concurrently.");
      }
      await this.audit(tx, businessId, recordId, "ACCOUNTING_EVENT_FAILED", actor, {
        failureCode: code.slice(0, 120),
        failureMessage: message.slice(0, 2000),
      });
    });
  }

  async resetFailedForRetry(
    businessId: string,
    recordId: string,
    actor: AccountingEventActorContext,
  ): Promise<void> {
    if (!actor.reason?.trim()) {
      throw new ConflictException("A retry reason is required for a failed accounting event.");
    }
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const updated = await tx.accountingEvent.updateMany({
        where: { id: recordId, businessId, status: AccountingEventStatus.FAILED },
        data: {
          status: AccountingEventStatus.RECEIVED,
          failureCode: null,
          failureMessage: null,
        },
      });
      if (updated.count !== 1) {
        const event = await this.requireEvent(tx, businessId, recordId);
        throw new ConflictException(
          `Only FAILED accounting events can be reset for retry (current: ${event.status}).`,
        );
      }
      await this.audit(tx, businessId, recordId, "ACCOUNTING_EVENT_RETRY_APPROVED", actor);
    });
  }

  private async requireEvent(tx: Prisma.TransactionClient, businessId: string, recordId: string) {
    const event = await tx.accountingEvent.findFirst({
      where: { id: recordId, businessId },
      select: { id: true, status: true },
    });
    if (!event) throw new NotFoundException("Accounting event was not found.");
    return event;
  }

  private async audit(
    tx: Prisma.TransactionClient,
    businessId: string,
    entityId: string,
    action: string,
    actor: AccountingEventActorContext,
    metadata?: Prisma.InputJsonObject,
  ): Promise<void> {
    await tx.financeAuditEvent.create({
      data: {
        businessId,
        entityType: "ACCOUNTING_EVENT",
        entityId,
        action,
        actorUserId: actor.actorUserId,
        actorName: actor.actorName,
        reason: actor.reason,
        metadata,
      },
    });
  }
}
