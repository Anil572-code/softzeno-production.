import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { AccountingEvent, Prisma } from "@prisma/client";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  AccountingEventAcceptanceResult,
  AccountingEventActorContext,
  NormalizedAccountingEventV1,
} from "../contracts/accounting-event-acceptance.contract";
import { AccountingEventV1 } from "../contracts/accounting-event-v1.contract";
import { AccountingEventValidationService } from "./accounting-event-validation.service";

const EVENT_INCLUDE = {
  reversesEvent: { select: { eventId: true } },
  correctsEvent: { select: { eventId: true } },
} as const;

type ExistingAccountingEvent = Prisma.AccountingEventGetPayload<{
  include: typeof EVENT_INCLUDE;
}>;

@Injectable()
export class AccountingEventGateway {
  constructor(
    private readonly prisma: PrismaService,
    private readonly validation: AccountingEventValidationService,
  ) {}

  /**
   * Canonical Finance ingestion boundary.
   * Operational modules submit economic facts only. No GL account ids or
   * debit/credit rows are accepted by this interface.
   */
  async accept(
    event: AccountingEventV1,
    actor: AccountingEventActorContext = {},
  ): Promise<AccountingEventAcceptanceResult> {
    if (String(event?.eventType).trim().toUpperCase() === "INVENTORY_SALES_RETURN_RESTORATION") throw new ConflictException("Physical return events must originate inside governed Inventory reconciliation.");
    const normalized = this.validation.normalizeAndValidate(event);

    try {
      return await this.prisma.$transaction(tx => this.acceptInTransaction(tx, event, actor));
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const replay = await this.prisma.accountingEvent.findUnique({
          where: {
            businessId_idempotencyKey: {
              businessId: normalized.businessId,
              idempotencyKey: normalized.idempotencyKey,
            },
          },
          include: EVENT_INCLUDE,
        });
        if (replay) {
          this.assertReplayMatches(replay, normalized);
          return this.result(replay, true);
        }
        throw new ConflictException(
          "Accounting event conflicts with an existing event relationship or unique identity.",
        );
      }
      throw error;
    }
  }

  // Internal-only transaction composition; no HTTP endpoint exposes this method.
  async acceptInTransaction(tx: Prisma.TransactionClient, event: AccountingEventV1, actor: AccountingEventActorContext = {}): Promise<AccountingEventAcceptanceResult> {
    const normalized = this.validation.normalizeAndValidate(event);
        await this.assertReferences(tx, normalized);

        const existingByIdempotency = await tx.accountingEvent.findUnique({
          where: {
            businessId_idempotencyKey: {
              businessId: normalized.businessId,
              idempotencyKey: normalized.idempotencyKey,
            },
          },
          include: EVENT_INCLUDE,
        });
        if (existingByIdempotency) {
          this.assertReplayMatches(existingByIdempotency, normalized);
          return this.result(existingByIdempotency, true);
        }

        const existingByEventId = await tx.accountingEvent.findUnique({
          where: {
            businessId_eventId: {
              businessId: normalized.businessId,
              eventId: normalized.eventId,
            },
          },
          include: EVENT_INCLUDE,
        });
        if (existingByEventId) {
          throw new ConflictException(
            "Accounting eventId already exists with a different idempotency identity.",
          );
        }

        const relationships = await this.resolveRelationships(tx, normalized);
        const created = await tx.accountingEvent.create({
          data: {
            eventId: normalized.eventId,
            businessId: normalized.businessId,
            idempotencyKey: normalized.idempotencyKey,
            schemaVersion: normalized.schemaVersion,
            eventType: normalized.eventType,
            sourceModule: normalized.source.module,
            sourceDocumentType: normalized.source.documentType,
            sourceDocumentId: normalized.source.documentId,
            sourceDocumentNumber: normalized.source.documentNumber,
            sourceRevision: normalized.source.sourceRevision,
            businessDate: new Date(`${normalized.dates.businessDate}T00:00:00.000Z`),
            postingDate: new Date(`${normalized.dates.postingDate}T00:00:00.000Z`),
            occurredAt: new Date(normalized.dates.occurredAt),
            currency: normalized.currency,
            outletId: normalized.dimensions.outletId,
            propertyRef: normalized.dimensions.propertyRef,
            departmentRef: normalized.dimensions.departmentRef,
            costCenterRef: normalized.dimensions.costCenterRef,
            revenueCenterRef: normalized.dimensions.revenueCenterRef,
            counterpartyKind: normalized.counterparty?.kind,
            counterpartyEntityId: normalized.counterparty?.sourceEntityId,
            legacyLedgerAccountId: normalized.counterparty?.legacyLedgerAccountId,
            counterpartyName: normalized.counterparty?.nameSnapshot,
            counterpartyPanOrVat: normalized.counterparty?.panOrVatSnapshot,
            netAmount: normalized.totals.netAmount,
            taxableAmount: normalized.totals.taxableAmount,
            nonTaxableAmount: normalized.totals.nonTaxableAmount,
            inputVatAmount: normalized.totals.inputVatAmount,
            outputVatAmount: normalized.totals.outputVatAmount,
            grossAmount: normalized.totals.grossAmount,
            components: normalized.components as unknown as Prisma.InputJsonValue,
            metadataSnapshot: normalized.metadataSnapshot as Prisma.InputJsonValue,
            reversesEventId: relationships.reversesRecordId,
            correctsEventId: relationships.correctsRecordId,
          },
        });

        await tx.financeAuditEvent.create({
          data: {
            businessId: normalized.businessId,
            entityType: "ACCOUNTING_EVENT",
            entityId: created.id,
            action: "ACCOUNTING_EVENT_ACCEPTED",
            actorUserId: actor.actorUserId,
            actorName: actor.actorName,
            reason: actor.reason,
            afterState: {
              eventId: normalized.eventId,
              eventType: normalized.eventType,
              sourceModule: normalized.source.module,
              sourceDocumentType: normalized.source.documentType,
              sourceDocumentId: normalized.source.documentId,
              sourceRevision: normalized.source.sourceRevision,
              idempotencyKey: normalized.idempotencyKey,
              status: created.status,
            },
            metadata: {
              schemaVersion: normalized.schemaVersion,
              reversesEventId: normalized.relationship?.reversesEventId ?? null,
              correctsEventId: normalized.relationship?.correctsEventId ?? null,
            },
          },
        });

        return this.result(created, false);
  }

  private async assertReferences(
    tx: Prisma.TransactionClient,
    event: NormalizedAccountingEventV1,
  ): Promise<void> {
    const business = await tx.business.findUnique({
      where: { id: event.businessId },
      select: { id: true },
    });
    if (!business) {
      throw new NotFoundException("Accounting event business does not exist.");
    }

    if (event.dimensions.outletId) {
      const outlet = await tx.outlet.findFirst({
        where: { id: event.dimensions.outletId, businessId: event.businessId },
        select: { id: true },
      });
      if (!outlet) {
        throw new NotFoundException(
          "Accounting event outlet does not belong to the event business.",
        );
      }
    }

    if (event.counterparty?.legacyLedgerAccountId) {
      const ledgerAccount = await tx.ledgerAccount.findFirst({
        where: {
          id: event.counterparty.legacyLedgerAccountId,
          businessId: event.businessId,
        },
        select: { id: true },
      });
      if (!ledgerAccount) {
        throw new NotFoundException(
          "Legacy Ledger account does not belong to the event business.",
        );
      }
    }
  }

  private async resolveRelationships(
    tx: Prisma.TransactionClient,
    event: NormalizedAccountingEventV1,
  ): Promise<{ reversesRecordId?: string; correctsRecordId?: string }> {
    const resolve = async (eventId: string | undefined, label: string) => {
      if (!eventId) return undefined;
      const target = await tx.accountingEvent.findUnique({
        where: {
          businessId_eventId: {
            businessId: event.businessId,
            eventId,
          },
        },
        select: { id: true },
      });
      if (!target) {
        throw new NotFoundException(`${label} accounting event was not found.`);
      }
      return target.id;
    };

    return {
      reversesRecordId: await resolve(
        event.relationship?.reversesEventId,
        "Reversal target",
      ),
      correctsRecordId: await resolve(
        event.relationship?.correctsEventId,
        "Correction target",
      ),
    };
  }

  private assertReplayMatches(
    existing: ExistingAccountingEvent,
    incoming: NormalizedAccountingEventV1,
  ): void {
    const existingSignature = this.stableStringify({
      eventId: existing.eventId,
      businessId: existing.businessId,
      idempotencyKey: existing.idempotencyKey,
      schemaVersion: existing.schemaVersion,
      eventType: existing.eventType,
      source: {
        module: existing.sourceModule,
        documentType: existing.sourceDocumentType,
        documentId: existing.sourceDocumentId,
        documentNumber: existing.sourceDocumentNumber ?? undefined,
        sourceRevision: existing.sourceRevision,
      },
      dates: {
        businessDate: existing.businessDate.toISOString().slice(0, 10),
        postingDate: existing.postingDate.toISOString().slice(0, 10),
        occurredAt: existing.occurredAt.toISOString(),
      },
      currency: existing.currency,
      dimensions: {
        outletId: existing.outletId ?? undefined,
        propertyRef: existing.propertyRef ?? undefined,
        departmentRef: existing.departmentRef ?? undefined,
        costCenterRef: existing.costCenterRef ?? undefined,
        revenueCenterRef: existing.revenueCenterRef ?? undefined,
      },
      counterparty: existing.counterpartyKind
        ? {
            kind: existing.counterpartyKind,
            sourceEntityId: existing.counterpartyEntityId ?? undefined,
            legacyLedgerAccountId: existing.legacyLedgerAccountId ?? undefined,
            nameSnapshot: existing.counterpartyName ?? undefined,
            panOrVatSnapshot: existing.counterpartyPanOrVat ?? undefined,
          }
        : undefined,
      totals: {
        netAmount: existing.netAmount?.toString(),
        taxableAmount: existing.taxableAmount?.toString(),
        nonTaxableAmount: existing.nonTaxableAmount?.toString(),
        inputVatAmount: existing.inputVatAmount?.toString(),
        outputVatAmount: existing.outputVatAmount?.toString(),
        grossAmount: existing.grossAmount.toString(),
      },
      components: existing.components,
      relationship:
        existing.reversesEvent?.eventId || existing.correctsEvent?.eventId
          ? {
              reversesEventId: existing.reversesEvent?.eventId,
              correctsEventId: existing.correctsEvent?.eventId,
            }
          : undefined,
      metadataSnapshot: existing.metadataSnapshot,
    });

    const incomingSignature = this.stableStringify(incoming);
    if (existingSignature !== incomingSignature) {
      throw new ConflictException(
        "Accounting event idempotency key was replayed with different economic facts.",
      );
    }
  }

  private result(
    event: Pick<AccountingEvent, "id" | "eventId" | "businessId" | "idempotencyKey" | "status" | "acceptedAt">,
    idempotentReplay: boolean,
  ): AccountingEventAcceptanceResult {
    return {
      recordId: event.id,
      eventId: event.eventId,
      businessId: event.businessId,
      idempotencyKey: event.idempotencyKey,
      status: event.status,
      acceptedAt: event.acceptedAt.toISOString(),
      idempotentReplay,
    };
  }

  private stableStringify(value: unknown): string {
    const normalize = (input: unknown): unknown => {
      if (Array.isArray(input)) return input.map(normalize);
      if (input && typeof input === "object") {
        return Object.fromEntries(
          Object.entries(input as Record<string, unknown>)
            .filter(([, nested]) => nested !== undefined)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, nested]) => [key, normalize(nested)]),
        );
      }
      return input;
    };
    return JSON.stringify(normalize(value));
  }
}
