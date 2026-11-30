import { Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import { ACCOUNTING_EVENT_IDEMPOTENCY_PREFIX } from "../constants/accounting-event-authority.constants";
import { AccountingEventIdempotencyIdentityInput } from "../contracts/accounting-event-acceptance.contract";

@Injectable()
export class AccountingEventIdentityService {
  buildIdempotencyKey(input: AccountingEventIdempotencyIdentityInput): string {
    const sourceRevision = input.source.sourceRevision ?? 1;
    const identity = {
      schema: ACCOUNTING_EVENT_IDEMPOTENCY_PREFIX,
      businessId: input.businessId.trim(),
      eventType: input.eventType.trim().toUpperCase(),
      sourceModule: input.source.module,
      sourceDocumentType: input.source.documentType.trim().toUpperCase(),
      sourceDocumentId: input.source.documentId.trim(),
      sourceRevision,
    };

    const digest = createHash("sha256")
      .update(JSON.stringify(identity), "utf8")
      .digest("hex");

    return `${ACCOUNTING_EVENT_IDEMPOTENCY_PREFIX}:${digest}`;
  }
}
