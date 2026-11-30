export type PartyLedgerIdentityTypeValue =
  | "CUSTOMER"
  | "SUPPLIER"
  | "WORKFORCE_EMPLOYEE"
  | "OWNER"
  | "OTHER_EXTERNAL";

export type LinkPartyLedgerIdentityDto = {
  identityType?: PartyLedgerIdentityTypeValue;
  sourceEntityId?: string;
  expectedVersion?: number | string;
  reason?: string;
};

export type PartyLedgerAuditQueryDto = {
  accountId?: string;
  action?: string;
  take?: number | string;
};
