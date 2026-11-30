export type PosSettlementIntentPart = {
  method: string;
  channel: string | null;
  amountMinor: number;
  referenceNumber: string | null;
  provider: string | null;
  acceptanceProfileId: string | null;
  merchantReference: string | null;
  terminalReference: string | null;
  bankName: string | null;
  bankAccountId: string | null;
  chequeDate: string | null;
  chequeBranchName: string | null;
  ledgerAccountId: string | null;
};

export type PosSettlementIntent = {
  payableMinor: number;
  totalReceivedMinor: number;
  changeReturnMinor: number;
  requestedOutletId: string | null;
  requestedTerminalId: string | null;
  creditAccountId: string | null;
  parts: PosSettlementIntentPart[];
};

function cleanNullable(value: string | null | undefined): string | null {
  const cleaned = String(value ?? "").trim();
  return cleaned || null;
}

function normalizePart(
  part: PosSettlementIntentPart,
): PosSettlementIntentPart {
  return {
    method: String(part.method || "").trim(),
    channel: cleanNullable(part.channel),
    amountMinor: Number(part.amountMinor),
    referenceNumber: cleanNullable(part.referenceNumber),
    provider: cleanNullable(part.provider),
    acceptanceProfileId: cleanNullable(part.acceptanceProfileId),
    merchantReference: cleanNullable(part.merchantReference),
    terminalReference: cleanNullable(part.terminalReference),
    bankName: cleanNullable(part.bankName),
    bankAccountId: cleanNullable(part.bankAccountId),
    chequeDate: cleanNullable(part.chequeDate),
    chequeBranchName: cleanNullable(part.chequeBranchName),
    ledgerAccountId: cleanNullable(part.ledgerAccountId),
  };
}

function partFingerprint(
  part: PosSettlementIntentPart,
): string {
  const normalized = normalizePart(part);
  return JSON.stringify([
    normalized.method,
    normalized.channel,
    normalized.amountMinor,
    normalized.referenceNumber,
    normalized.provider,
    normalized.acceptanceProfileId,
    normalized.merchantReference,
    normalized.terminalReference,
    normalized.bankName,
    normalized.bankAccountId,
    normalized.chequeDate,
    normalized.chequeBranchName,
    normalized.ledgerAccountId,
  ]);
}

export function buildPosSettlementIntent(
  intent: PosSettlementIntent,
): PosSettlementIntent {
  return {
    payableMinor: Number(intent.payableMinor),
    totalReceivedMinor: Number(intent.totalReceivedMinor),
    changeReturnMinor: Number(intent.changeReturnMinor),
    requestedOutletId: cleanNullable(intent.requestedOutletId),
    requestedTerminalId: cleanNullable(intent.requestedTerminalId),
    creditAccountId: cleanNullable(intent.creditAccountId),
    parts: intent.parts
      .map((part) => normalizePart(part))
      .sort((left, right) =>
        partFingerprint(left).localeCompare(
          partFingerprint(right),
        ),
      ),
  };
}

export function posSettlementIntentMatches(
  existingIntent: PosSettlementIntent,
  requestedIntent: PosSettlementIntent,
): boolean {
  const existing = buildPosSettlementIntent(existingIntent);
  const requested = buildPosSettlementIntent(requestedIntent);

  if (existing.payableMinor !== requested.payableMinor) {
    return false;
  }
  if (
    existing.totalReceivedMinor !==
    requested.totalReceivedMinor
  ) {
    return false;
  }
  if (
    existing.changeReturnMinor !==
    requested.changeReturnMinor
  ) {
    return false;
  }

  if (
    requested.requestedOutletId &&
    existing.requestedOutletId !==
      requested.requestedOutletId
  ) {
    return false;
  }

  if (
    requested.requestedTerminalId &&
    existing.requestedTerminalId !==
      requested.requestedTerminalId
  ) {
    return false;
  }

  if (
    existing.creditAccountId !==
    requested.creditAccountId
  ) {
    return false;
  }

  if (existing.parts.length !== requested.parts.length) {
    return false;
  }

  const existingParts = existing.parts.map(partFingerprint);
  const requestedParts = requested.parts.map(partFingerprint);

  return existingParts.every(
    (fingerprint, index) =>
      fingerprint === requestedParts[index],
  );
}
