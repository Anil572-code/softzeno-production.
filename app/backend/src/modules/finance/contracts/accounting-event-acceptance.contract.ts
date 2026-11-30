import { AccountingEventStatus } from "@prisma/client";
import { AccountingEventV1 } from "./accounting-event-v1.contract";

export type AccountingEventActorContext = {
  actorUserId?: string;
  actorName?: string;
  reason?: string;
};

export type AccountingEventAcceptanceResult = {
  recordId: string;
  eventId: string;
  businessId: string;
  idempotencyKey: string;
  status: AccountingEventStatus;
  acceptedAt: string;
  idempotentReplay: boolean;
};

export type AccountingEventIdempotencyIdentityInput = Pick<
  AccountingEventV1,
  "businessId" | "eventType"
> & {
  source: AccountingEventV1["source"];
};

export type NormalizedAccountingEventV1 = AccountingEventV1 & {
  source: AccountingEventV1["source"] & { sourceRevision: number };
};
