import {
  buildPosSettlementIntent,
  posSettlementIntentMatches,
  PosSettlementIntent,
} from "./pos-settlement-idempotency.util";

function assert(
  condition: boolean,
  message: string,
): void {
  if (!condition) {
    throw new Error(message);
  }
}

function baseIntent(): PosSettlementIntent {
  return buildPosSettlementIntent({
    payableMinor: 500000,
    totalReceivedMinor: 500000,
    changeReturnMinor: 0,
    requestedOutletId: "OUTLET-1",
    requestedTerminalId: "TERM-1",
    creditAccountId: null,
    parts: [
      {
        method: "Cash",
        channel: "CashDrawer",
        amountMinor: 200000,
        referenceNumber: null,
        provider: null,
        bankName: null,
        bankAccountId: null,
        ledgerAccountId: null,
      
        acceptanceProfileId: null,
        merchantReference: null,
        terminalReference: null,
        chequeDate: null,
        chequeBranchName: null,
      },
      {
        method: "QR",
        channel: "QR",
        amountMinor: 300000,
        referenceNumber: "REF-001",
        provider: "Provider",
        bankName: null,
        bankAccountId: null,
        ledgerAccountId: null,
      
        acceptanceProfileId: null,
        merchantReference: null,
        terminalReference: null,
        chequeDate: null,
        chequeBranchName: null,
      },
    ],
  });
}

export function runPay1C2AIdempotencyMatrix(): void {
  const existing = baseIntent();

  const reordered = buildPosSettlementIntent({
    ...existing,
    parts: [...existing.parts].reverse(),
  });

  assert(
    posSettlementIntentMatches(existing, reordered),
    "Equivalent split payment must be order independent.",
  );

  const differentReference = buildPosSettlementIntent({
    ...existing,
    parts: existing.parts.map((part) =>
      part.method === "QR"
        ? {
            ...part,
            referenceNumber: "REF-002",
          }
        : part,
    ),
  });

  assert(
    !posSettlementIntentMatches(
      existing,
      differentReference,
    ),
    "Different electronic-payment reference must not replay idempotently.",
  );

  const differentTender = buildPosSettlementIntent({
    ...existing,
    totalReceivedMinor: 550000,
    changeReturnMinor: 50000,
  });

  assert(
    !posSettlementIntentMatches(existing, differentTender),
    "Different cash tender/change evidence must not replay idempotently.",
  );

  const noScopeProvided = buildPosSettlementIntent({
    ...existing,
    requestedOutletId: null,
    requestedTerminalId: null,
  });

  assert(
    posSettlementIntentMatches(
      existing,
      noScopeProvided,
    ),
    "Omitted outlet/terminal request scope should not defeat an otherwise exact retry.",
  );

  const wrongTerminal = buildPosSettlementIntent({
    ...existing,
    requestedTerminalId: "TERM-2",
  });

  assert(
    !posSettlementIntentMatches(existing, wrongTerminal),
    "Explicit terminal mismatch must not replay idempotently.",
  );

  const creditExisting = buildPosSettlementIntent({
    payableMinor: 100000,
    totalReceivedMinor: 0,
    changeReturnMinor: 0,
    requestedOutletId: "OUTLET-1",
    requestedTerminalId: "TERM-1",
    creditAccountId: "LEDGER-1",
    parts: [
      {
        method: "Credit",
        channel: null,
        amountMinor: 100000,
        referenceNumber: null,
        provider: null,
        bankName: null,
        bankAccountId: null,
        ledgerAccountId: "LEDGER-1",
      
        acceptanceProfileId: null,
        merchantReference: null,
        terminalReference: null,
        chequeDate: null,
        chequeBranchName: null,
      },
    ],
  });

  const creditWrongAccount = buildPosSettlementIntent({
    ...creditExisting,
    creditAccountId: "LEDGER-2",
    parts: creditExisting.parts.map((part) => ({
      ...part,
      ledgerAccountId: "LEDGER-2",
    })),
  });

  assert(
    !posSettlementIntentMatches(
      creditExisting,
      creditWrongAccount,
    ),
    "Credit replay must preserve the exact receivable account.",
  );
}

