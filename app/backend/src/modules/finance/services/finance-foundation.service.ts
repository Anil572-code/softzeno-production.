import { BadRequestException, Injectable } from "@nestjs/common";
import {
  ACCOUNTING_EVENT_SCHEMA_VERSION,
  FINANCE_DEFAULT_CURRENCY,
  FINANCE_FOUNDATION_VERSION,
} from "../constants/finance-foundation.constants";
import { AccountingEventV1 } from "../contracts/accounting-event-v1.contract";
import { FinanceFoundationDescriptor } from "../contracts/finance-foundation.contract";

@Injectable()
export class FinanceFoundationService {
  descriptor(): FinanceFoundationDescriptor {
    return {
      version: FINANCE_FOUNDATION_VERSION,
      accountingEventSchemaVersion: ACCOUNTING_EVENT_SCHEMA_VERSION,
      defaultCurrency: FINANCE_DEFAULT_CURRENCY,
      architecture: [
        "ACCOUNTING_EVENT",
        "POSTING_RULE",
        "JOURNAL",
        "SUBLEDGER",
        "GENERAL_LEDGER",
        "FINANCIAL_STATEMENTS",
      ],
      invariants: [
        "Operational modules never write arbitrary GL rows.",
        "Posted journals are immutable and corrected by reversal/correction.",
        "Every posted journal must balance debit and credit.",
        "Accounting event idempotency is tenant-scoped and database-enforced.",
        "Financial statements derive only from posted canonical journal lines.",
        "Existing fiscal invoice identity and evidence remain authoritative.",
        "Existing POS cash-session authority remains authoritative for physical cash.",
      ],
    };
  }

  /**
   * Lightweight envelope validation only. Full semantic/idempotency/posting
   * validation belongs to C2 after the shared Prisma authority is integrated.
   */
  assertEventEnvelope(event: AccountingEventV1): void {
    if (event.schemaVersion !== ACCOUNTING_EVENT_SCHEMA_VERSION) {
      throw new BadRequestException(
        `Unsupported accounting event schema version: ${event.schemaVersion}`,
      );
    }
    if (!event.eventId?.trim() || !event.businessId?.trim()) {
      throw new BadRequestException("Accounting event identity is required.");
    }
    if (!event.idempotencyKey?.trim()) {
      throw new BadRequestException("Accounting event idempotency key is required.");
    }
    if (!event.eventType?.trim()) {
      throw new BadRequestException("Accounting event type is required.");
    }
    if (!event.source?.module || !event.source?.documentType?.trim() || !event.source?.documentId?.trim()) {
      throw new BadRequestException("Accounting event source identity is required.");
    }
    if (!event.dates?.businessDate || !event.dates?.postingDate || !event.dates?.occurredAt) {
      throw new BadRequestException("Accounting event dates are required.");
    }
    if (!event.currency?.trim()) {
      throw new BadRequestException("Accounting event currency is required.");
    }
    if (!event.totals?.grossAmount?.trim()) {
      throw new BadRequestException("Accounting event gross amount is required.");
    }
    if (!Array.isArray(event.components)) {
      throw new BadRequestException("Accounting event components are required.");
    }
    for (const component of event.components) {
      if (!component?.code?.trim() || !component?.amount?.trim()) {
        throw new BadRequestException(
          "Every accounting event component requires code and amount.",
        );
      }
    }
  }
}
