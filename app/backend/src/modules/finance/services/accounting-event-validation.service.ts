import { BadRequestException, Injectable } from "@nestjs/common";
import {
  ACCOUNTING_EVENT_MAX_COMPONENT_METADATA_BYTES,
  ACCOUNTING_EVENT_MAX_COMPONENTS,
  ACCOUNTING_EVENT_MAX_METADATA_BYTES,
  ACCOUNTING_EVENT_FORBIDDEN_GL_KEYS,
} from "../constants/accounting-event-authority.constants";
import {
  ACCOUNTING_EVENT_SCHEMA_VERSION,
  ACCOUNTING_EVENT_SOURCE_MODULES,
  FINANCE_DEFAULT_CURRENCY,
} from "../constants/finance-foundation.constants";
import { NormalizedAccountingEventV1 } from "../contracts/accounting-event-acceptance.contract";
import {
  AccountingCounterpartyKind,
  AccountingEventComponentV1,
  AccountingEventV1,
} from "../contracts/accounting-event-v1.contract";
import { AccountingEventIdentityService } from "./accounting-event-identity.service";
import { AccountingEventRegistryService } from "./accounting-event-registry.service";

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/;
const CODE = /^[A-Z][A-Z0-9_]{1,63}$/;
const MONEY = /^(?:0|[1-9]\d{0,17})(?:\.\d{1,8})?$/;
const COUNTERPARTY_KINDS = new Set<AccountingCounterpartyKind>([
  "CUSTOMER",
  "SUPPLIER",
  "STAFF",
  "OWNER",
  "OTHER",
]);

@Injectable()
export class AccountingEventValidationService {
  constructor(
    private readonly identity: AccountingEventIdentityService,
    private readonly registry: AccountingEventRegistryService,
  ) {}

  normalizeAndValidate(event: AccountingEventV1): NormalizedAccountingEventV1 {
    if (!event || typeof event !== "object") {
      throw new BadRequestException("Accounting event payload is required.");
    }
    if (event.schemaVersion !== ACCOUNTING_EVENT_SCHEMA_VERSION) {
      throw new BadRequestException(
        `Unsupported accounting event schema version: ${String(event.schemaVersion)}`,
      );
    }

    const eventId = this.requiredText(event.eventId, "eventId", 160);
    const businessId = this.requiredText(event.businessId, "businessId", 160);
    const eventType = this.requiredCode(event.eventType, "eventType");
    const sourceModule = event.source?.module;
    if (
      typeof sourceModule !== "string" ||
      !(ACCOUNTING_EVENT_SOURCE_MODULES as readonly string[]).includes(sourceModule)
    ) {
      throw new BadRequestException(`Unsupported accounting event source module: ${String(sourceModule)}`);
    }

    const sourceDocumentType = this.requiredCode(
      event.source?.documentType,
      "source.documentType",
    );
    const sourceDocumentId = this.requiredText(
      event.source?.documentId,
      "source.documentId",
      240,
    );
    const sourceDocumentNumber = this.optionalText(
      event.source?.documentNumber,
      "source.documentNumber",
      160,
    );
    const sourceRevision = event.source?.sourceRevision ?? 1;
    if (!Number.isSafeInteger(sourceRevision) || sourceRevision < 1) {
      throw new BadRequestException("source.sourceRevision must be a positive integer.");
    }

    this.registry.assertSourceAllowed(eventType, sourceModule);

    const businessDate = this.dateOnly(event.dates?.businessDate, "dates.businessDate");
    const postingDate = this.dateOnly(event.dates?.postingDate, "dates.postingDate");
    const occurredAt = this.timestamp(event.dates?.occurredAt, "dates.occurredAt");

    const currency = this.requiredText(event.currency, "currency", 3).toUpperCase();
    if (currency !== FINANCE_DEFAULT_CURRENCY) {
      throw new BadRequestException(
        `Finance C2 currently accepts ${FINANCE_DEFAULT_CURRENCY} events only.`,
      );
    }

    const dimensions = {
      outletId: this.optionalText(event.dimensions?.outletId, "dimensions.outletId", 160),
      propertyRef: this.optionalText(event.dimensions?.propertyRef, "dimensions.propertyRef", 160),
      departmentRef: this.optionalText(event.dimensions?.departmentRef, "dimensions.departmentRef", 160),
      costCenterRef: this.optionalText(event.dimensions?.costCenterRef, "dimensions.costCenterRef", 160),
      revenueCenterRef: this.optionalText(event.dimensions?.revenueCenterRef, "dimensions.revenueCenterRef", 160),
    };

    let counterparty: AccountingEventV1["counterparty"];
    if (event.counterparty) {
      if (!COUNTERPARTY_KINDS.has(event.counterparty.kind)) {
        throw new BadRequestException(`Unsupported counterparty kind: ${String(event.counterparty.kind)}`);
      }
      counterparty = {
        kind: event.counterparty.kind,
        sourceEntityId: this.optionalText(event.counterparty.sourceEntityId, "counterparty.sourceEntityId", 160),
        legacyLedgerAccountId: this.optionalText(event.counterparty.legacyLedgerAccountId, "counterparty.legacyLedgerAccountId", 160),
        nameSnapshot: this.optionalText(event.counterparty.nameSnapshot, "counterparty.nameSnapshot", 240),
        panOrVatSnapshot: this.optionalText(event.counterparty.panOrVatSnapshot, "counterparty.panOrVatSnapshot", 80),
      };
    }

    const totals = {
      netAmount: this.optionalMoney(event.totals?.netAmount, "totals.netAmount"),
      taxableAmount: this.optionalMoney(event.totals?.taxableAmount, "totals.taxableAmount"),
      nonTaxableAmount: this.optionalMoney(event.totals?.nonTaxableAmount, "totals.nonTaxableAmount"),
      inputVatAmount: this.optionalMoney(event.totals?.inputVatAmount, "totals.inputVatAmount"),
      outputVatAmount: this.optionalMoney(event.totals?.outputVatAmount, "totals.outputVatAmount"),
      grossAmount: this.money(event.totals?.grossAmount, "totals.grossAmount"),
    };

    if (!Array.isArray(event.components) || event.components.length === 0) {
      throw new BadRequestException("Accounting event must contain at least one component.");
    }
    if (event.components.length > ACCOUNTING_EVENT_MAX_COMPONENTS) {
      throw new BadRequestException(
        `Accounting event exceeds ${ACCOUNTING_EVENT_MAX_COMPONENTS} components.`,
      );
    }
    const components = event.components.map((component, index) =>
      this.component(component, index),
    );

    const metadataSnapshot = this.jsonObject(
      event.metadataSnapshot,
      "metadataSnapshot",
      ACCOUNTING_EVENT_MAX_METADATA_BYTES,
    );

    this.assertNoGlInstructions({ components, metadataSnapshot });

    const relationship = event.relationship
      ? {
          reversesEventId: this.optionalText(
            event.relationship.reversesEventId,
            "relationship.reversesEventId",
            160,
          ),
          correctsEventId: this.optionalText(
            event.relationship.correctsEventId,
            "relationship.correctsEventId",
            160,
          ),
        }
      : undefined;

    if (relationship?.reversesEventId && relationship.correctsEventId) {
      throw new BadRequestException(
        "An accounting event cannot both reverse and correct another event.",
      );
    }
    if (relationship?.reversesEventId === eventId || relationship?.correctsEventId === eventId) {
      throw new BadRequestException("An accounting event cannot reference itself.");
    }

    const normalized: NormalizedAccountingEventV1 = {
      schemaVersion: ACCOUNTING_EVENT_SCHEMA_VERSION,
      eventId,
      businessId,
      idempotencyKey: this.requiredText(event.idempotencyKey, "idempotencyKey", 96),
      eventType,
      source: {
        module: sourceModule,
        documentType: sourceDocumentType,
        documentId: sourceDocumentId,
        ...(sourceDocumentNumber ? { documentNumber: sourceDocumentNumber } : {}),
        sourceRevision,
      },
      dates: { businessDate, postingDate, occurredAt },
      currency,
      dimensions,
      ...(counterparty ? { counterparty } : {}),
      totals,
      components,
      ...(relationship && (relationship.reversesEventId || relationship.correctsEventId)
        ? { relationship }
        : {}),
      metadataSnapshot,
    };

    const expectedIdempotencyKey = this.identity.buildIdempotencyKey(normalized);
    if (normalized.idempotencyKey !== expectedIdempotencyKey) {
      throw new BadRequestException(
        "Accounting event idempotencyKey does not match the canonical source identity.",
      );
    }

    const hasPositiveEconomicAmount = [
      ...Object.values(totals),
      ...components.map((component) => component.amount),
    ].some((value) => typeof value === "string" && /[1-9]/.test(value.replace(".", "")));
    if (!hasPositiveEconomicAmount) {
      throw new BadRequestException("Accounting event must contain a positive economic amount.");
    }

    return normalized;
  }

  private component(component: AccountingEventComponentV1, index: number): AccountingEventComponentV1 {
    if (!component || typeof component !== "object") {
      throw new BadRequestException(`components[${index}] is invalid.`);
    }
    const code = this.requiredCode(component.code, `components[${index}].code`);
    const amount = this.money(component.amount, `components[${index}].amount`);
    const taxTreatment = this.optionalText(component.taxTreatment, `components[${index}].taxTreatment`, 80);
    const taxRate = this.optionalMoney(component.taxRate, `components[${index}].taxRate`);
    if (taxRate !== undefined && Number(taxRate) > 100) {
      throw new BadRequestException(`components[${index}].taxRate cannot exceed 100.`);
    }
    const metadata = component.metadata
      ? this.jsonObject(
          component.metadata,
          `components[${index}].metadata`,
          ACCOUNTING_EVENT_MAX_COMPONENT_METADATA_BYTES,
        )
      : undefined;
    return {
      code,
      amount,
      ...(taxTreatment ? { taxTreatment } : {}),
      ...(taxRate !== undefined ? { taxRate } : {}),
      ...(metadata ? { metadata } : {}),
    };
  }

  private requiredCode(value: unknown, field: string): string {
    const normalized = this.requiredText(value, field, 64).toUpperCase();
    if (!CODE.test(normalized)) {
      throw new BadRequestException(`${field} must use uppercase A-Z, 0-9 and underscores.`);
    }
    return normalized;
  }

  private requiredText(value: unknown, field: string, max: number): string {
    if (typeof value !== "string" || !value.trim()) {
      throw new BadRequestException(`${field} is required.`);
    }
    const normalized = value.trim();
    if (normalized.length > max) {
      throw new BadRequestException(`${field} exceeds ${max} characters.`);
    }
    return normalized;
  }

  private optionalText(value: unknown, field: string, max: number): string | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    return this.requiredText(value, field, max);
  }

  private money(value: unknown, field: string): string {
    if (typeof value !== "string") {
      throw new BadRequestException(`${field} must be a non-negative decimal string.`);
    }
    const normalized = value.trim();
    if (!MONEY.test(normalized)) {
      throw new BadRequestException(`${field} must be a non-negative decimal string with up to 8 decimals.`);
    }
    const [wholeRaw, fractionalRaw = ""] = normalized.split(".");
    const whole = wholeRaw.replace(/^0+(?=\d)/, "") || "0";
    const fractional = fractionalRaw.replace(/0+$/, "");
    return fractional ? `${whole}.${fractional}` : whole;
  }

  private optionalMoney(value: unknown, field: string): string | undefined {
    if (value === undefined || value === null || value === "") return undefined;
    return this.money(value, field);
  }

  private dateOnly(value: unknown, field: string): string {
    const text = this.requiredText(value, field, 10);
    if (!DATE_ONLY.test(text)) {
      throw new BadRequestException(`${field} must be YYYY-MM-DD.`);
    }
    const parsed = new Date(`${text}T00:00:00.000Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
      throw new BadRequestException(`${field} is not a valid calendar date.`);
    }
    return text;
  }

  private timestamp(value: unknown, field: string): string {
    const text = this.requiredText(value, field, 40);
    if (!ISO_WITH_ZONE.test(text)) {
      throw new BadRequestException(`${field} must be an ISO-8601 timestamp with timezone.`);
    }
    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) {
      throw new BadRequestException(`${field} is invalid.`);
    }
    return parsed.toISOString();
  }

  private jsonObject(value: unknown, field: string, maxBytes: number): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new BadRequestException(`${field} must be a JSON object.`);
    }
    let serialized: string;
    try {
      serialized = JSON.stringify(value);
    } catch {
      throw new BadRequestException(`${field} must be JSON serializable.`);
    }
    if (Buffer.byteLength(serialized, "utf8") > maxBytes) {
      throw new BadRequestException(`${field} exceeds ${maxBytes} bytes.`);
    }
    return JSON.parse(serialized) as Record<string, unknown>;
  }

  private assertNoGlInstructions(value: unknown, path = "event"): void {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach((item, index) => this.assertNoGlInstructions(item, `${path}[${index}]`));
      return;
    }
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (ACCOUNTING_EVENT_FORBIDDEN_GL_KEYS.has(key.toLowerCase())) {
        throw new BadRequestException(
          `Operational accounting event contains forbidden GL instruction at ${path}.${key}.`,
        );
      }
      this.assertNoGlInstructions(nested, `${path}.${key}`);
    }
  }
}
