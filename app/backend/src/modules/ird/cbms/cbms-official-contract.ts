import { createHash } from "crypto";
import {
  resolveCbmsOfficialDocumentDate,
  type CbmsOfficialDocumentDateAuthority,
} from "../../../common/utils/fiscal-year.util";

export const CBMS_OFFICIAL_ENDPOINTS = {
  BILL: "https://cbapi.ird.gov.np/api/bill",
  BILL_RETURN: "https://cbapi.ird.gov.np/api/billreturn",
} as const;

export const CBMS_OFFICIAL_RESPONSE_CODES = {
  SUCCESS: 200,
  CREDENTIAL_MISMATCH: 100,
  BILL_ALREADY_EXISTS_OR_REFERENCE_ERROR: 101,
  SAVE_EXCEPTION: 102,
  UNKNOWN_EXCEPTION: 103,
  MODEL_INVALID: 104,
  BILL_NOT_FOUND_FOR_RETURN: 105,
} as const;

export type CbmsOfficialDocumentType = "BILL" | "BILL_RETURN";

export type CbmsOfficialCredentials = {
  username: string;
  password: string;
  sellerPan: string;
};

export type CbmsLocalQueuePayload = Record<string, unknown>;

export type CbmsOfficialBillPayload = {
  username: string;
  password: string;
  seller_pan: string;
  buyer_pan: string;
  fiscal_year: string;
  buyer_name: string;
  invoice_number: string;
  invoice_date: string;
  total_sales: number;
  taxable_sales_vat: number;
  vat: number;
  excisable_amount: number;
  excise: number;
  taxable_sales_hst: number;
  hst: number;
  amount_for_esf: number;
  esf: number;
  export_sales: number;
  tax_exempted_sales: number;
  isrealtime: boolean;
  datetimeClient: string;
};

export type CbmsOfficialBillReturnPayload = {
  username: string;
  password: string;
  seller_pan: string;
  buyer_pan: string;
  fiscal_year: string;
  buyer_name: string;
  ref_invoice_number: string;
  credit_note_number: string;
  credit_note_date: string;
  reason_for_return: string;
  total_sales: number;
  taxable_sales_vat: number;
  vat: number;
  excisable_amount: number;
  excise: number;
  taxable_sales_hst: number;
  hst: number;
  amount_for_esf: number;
  esf: number;
  export_sales: number;
  tax_exempted_sales: number;
  isrealtime: boolean;
  datetimeClient: string;
};

export type CbmsOfficialPreparedRequest =
  | {
      documentType: "BILL";
      endpoint: typeof CBMS_OFFICIAL_ENDPOINTS.BILL;
      idempotencyKey: string;
      documentDateAuthority: CbmsOfficialDocumentDateAuthority;
      sanitizedPayload: Omit<CbmsOfficialBillPayload, "username" | "password">;
      payload: CbmsOfficialBillPayload;
    }
  | {
      documentType: "BILL_RETURN";
      endpoint: typeof CBMS_OFFICIAL_ENDPOINTS.BILL_RETURN;
      idempotencyKey: string;
      documentDateAuthority: CbmsOfficialDocumentDateAuthority;
      sanitizedPayload: Omit<
        CbmsOfficialBillReturnPayload,
        "username" | "password"
      >;
      payload: CbmsOfficialBillReturnPayload;
    };

function requiredText(
  value: unknown,
  label: string,
  maximumLength = 240,
) {
  const normalized = String(value ?? "").trim();
  if (!normalized) {
    throw new Error(`CBMS ${label} is required.`);
  }
  if (normalized.length > maximumLength) {
    throw new Error(`CBMS ${label} exceeds ${maximumLength} characters.`);
  }
  return normalized;
}

function optionalText(
  value: unknown,
  maximumLength = 240,
) {
  const normalized = String(value ?? "").trim();
  return normalized.slice(0, maximumLength);
}

function money(value: unknown, label: string) {
  const parsed = Number(value ?? 0);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`CBMS ${label} must be a non-negative finite number.`);
  }
  return Number(parsed.toFixed(2));
}

export function formatCbmsOfficialFiscalYear(value: unknown) {
  const internal = requiredText(value, "fiscal year", 40);

  if (internal !== "2083/84") {
    throw new Error(
      "CBMS fiscal-year serialization is certified only for internal fiscal year 2083/84.",
    );
  }

  return "2083.084";
}

function verifySellerPan(
  sourcePayload: CbmsLocalQueuePayload,
  credentials: CbmsOfficialCredentials,
) {
  const profilePan = requiredText(
    sourcePayload.businessPanOrVat,
    "source seller PAN",
    32,
  );
  const credentialPan = requiredText(
    credentials.sellerPan,
    "credential seller PAN",
    32,
  );

  if (profilePan !== credentialPan) {
    throw new Error(
      "CBMS seller PAN does not match the immutable/local fiscal payload PAN.",
    );
  }

  return credentialPan;
}

function sourceDocumentType(
  sourcePayload: CbmsLocalQueuePayload,
): CbmsOfficialDocumentType {
  const raw = String(sourcePayload.documentType ?? "").trim().toUpperCase();
  if (!raw) return "BILL";
  if (raw === "CREDIT_NOTE" || raw === "SALES_RETURN") return "BILL_RETURN";
  throw new Error(`Unsupported CBMS local document type: ${raw}`);
}

function deterministicIdentity(
  businessId: string,
  documentType: CbmsOfficialDocumentType,
  sourcePayload: CbmsLocalQueuePayload,
) {
  const localDocumentIdentity =
    documentType === "BILL"
      ? `${requiredText(sourcePayload.invoiceId, "invoice id", 120)}:${requiredText(
          sourcePayload.invoiceNumber,
          "invoice number",
          80,
        )}`
      : `${requiredText(
          sourcePayload.creditNoteId ?? sourcePayload.salesReturnId,
          "return document id",
          120,
        )}:${requiredText(
          sourcePayload.creditNoteNumber ?? sourcePayload.salesReturnNumber,
          "return document number",
          80,
        )}:${requiredText(
          sourcePayload.sourceInvoiceNumber,
          "source invoice number",
          80,
        )}`;

  return createHash("sha256")
    .update(
      `softzeno-cbms-v1:${businessId}:${documentType}:${localDocumentIdentity}`,
      "utf8",
    )
    .digest("hex");
}

/**
 * T2B.1 derives the CBMS legal document date from the immutable source
 * timestamp through the explicitly certified Nepal BS date table.
 *
 * The current authority is intentionally limited to FY 2083/84 and blocks
 * every date outside that certified window.
 */
export function prepareCbmsOfficialRequest(input: {
  businessId: string;
  sourcePayload: CbmsLocalQueuePayload;
  credentials: CbmsOfficialCredentials;
  sourceTimezone: string;
  clientDateTimeIso: string;
}): CbmsOfficialPreparedRequest {
  const {
    businessId,
    sourcePayload,
    credentials,
    sourceTimezone,
    clientDateTimeIso,
  } = input;

  const fiscalRuleVersion = String(
    sourcePayload.fiscalRuleVersion ?? '',
  )
    .trim()
    .toUpperCase();
  const fiscalDispositionCode = String(
    sourcePayload.fiscalDispositionCode ?? '',
  )
    .trim()
    .toUpperCase();

  if (
    fiscalRuleVersion.includes('CERTIFICATION_CANDIDATE') ||
    fiscalDispositionCode.includes('CERTIFICATION_CANDIDATE')
  ) {
    throw new Error(
      'CBMS live submission is blocked for an NC / Complimentary fiscal certification candidate. Promote the protected fiscal mapping only after formal IRD validation.',
    );
  }

  const username = requiredText(credentials.username, "username", 160);
  const password = requiredText(credentials.password, "password", 500);
  const sellerPan = verifySellerPan(sourcePayload, credentials);
  const fiscalYearInternal = requiredText(
    sourcePayload.fiscalYear,
    "fiscal year",
    40,
  );
  const fiscalYear = formatCbmsOfficialFiscalYear(
    fiscalYearInternal,
  );
  const buyerPan = optionalText(sourcePayload.customerPanOrVat, 32);
  const buyerName = optionalText(sourcePayload.customerName, 240);

  const clientDate = new Date(clientDateTimeIso);
  if (Number.isNaN(clientDate.getTime())) {
    throw new Error("CBMS datetimeClient must be a valid ISO date-time.");
  }

  const documentType = sourceDocumentType(sourcePayload);
  const sourceTimestampValue =
    documentType === "BILL"
      ? sourcePayload.finalizedAt
      : sourcePayload.issuedAt;
  const sourceTimestamp = new Date(
    requiredText(
      sourceTimestampValue,
      documentType === "BILL"
        ? "invoice finalized timestamp"
        : "return issued timestamp",
      80,
    ),
  );

  if (Number.isNaN(sourceTimestamp.getTime())) {
    throw new Error(
      "CBMS source document timestamp is invalid.",
    );
  }

  const documentDateAuthority =
    resolveCbmsOfficialDocumentDate({
      reference: sourceTimestamp,
      timezone: sourceTimezone,
      fiscalYearName: fiscalYearInternal,
    });
  const documentDate =
    documentDateAuthority.officialDate;
  const idempotencyKey = deterministicIdentity(
    requiredText(businessId, "business id", 120),
    documentType,
    sourcePayload,
  );

  const common = {
    username,
    password,
    seller_pan: sellerPan,
    buyer_pan: buyerPan,
    fiscal_year: fiscalYear,
    buyer_name: buyerName,
    total_sales: money(sourcePayload.grandTotal, "total_sales"),
    taxable_sales_vat: money(
      sourcePayload.taxableAmount,
      "taxable_sales_vat",
    ),
    vat: money(sourcePayload.vatAmount, "vat"),
    excisable_amount: 0,
    excise: 0,
    taxable_sales_hst: 0,
    hst: 0,
    amount_for_esf: 0,
    esf: 0,
    export_sales: 0,
    tax_exempted_sales: money(
      sourcePayload.nonTaxableAmount,
      "tax_exempted_sales",
    ),
    isrealtime: true,
    datetimeClient: clientDate.toISOString(),
  };

  if (documentType === "BILL") {
    const payload: CbmsOfficialBillPayload = {
      ...common,
      invoice_number: requiredText(
        sourcePayload.invoiceNumber,
        "invoice number",
        80,
      ),
      invoice_date: documentDate,
    };
    const { username: _username, password: _password, ...sanitizedPayload } =
      payload;
    return {
      documentType,
      endpoint: CBMS_OFFICIAL_ENDPOINTS.BILL,
      idempotencyKey,
      documentDateAuthority,
      sanitizedPayload,
      payload,
    };
  }

  const payload: CbmsOfficialBillReturnPayload = {
    ...common,
    ref_invoice_number: requiredText(
      sourcePayload.sourceInvoiceNumber,
      "reference invoice number",
      80,
    ),
    credit_note_number: requiredText(
      sourcePayload.creditNoteNumber ?? sourcePayload.salesReturnNumber,
      "credit note / return number",
      80,
    ),
    credit_note_date: documentDate,
    reason_for_return: requiredText(
      sourcePayload.reason,
      "reason for return",
      500,
    ),
  };
  const { username: _username, password: _password, ...sanitizedPayload } =
    payload;
  return {
    documentType,
    endpoint: CBMS_OFFICIAL_ENDPOINTS.BILL_RETURN,
    idempotencyKey,
    documentDateAuthority,
    sanitizedPayload,
    payload,
  };
}

export function classifyCbmsOfficialCode(
  documentType: CbmsOfficialDocumentType,
  code: number,
) {
  if (code === CBMS_OFFICIAL_RESPONSE_CODES.SUCCESS) {
    return {
      outcome: "ACCEPTED" as const,
      safeAutomaticSuccess: true,
      retryable: false,
      reason: "OFFICIAL_CODE_200",
    };
  }

  if (
    code ===
    CBMS_OFFICIAL_RESPONSE_CODES.BILL_ALREADY_EXISTS_OR_REFERENCE_ERROR
  ) {
    if (documentType === "BILL") {
      return {
        outcome: "AMBIGUOUS" as const,
        safeAutomaticSuccess: false,
        retryable: false,
        reason: "BILL_ALREADY_EXISTS_REQUIRES_RECONCILIATION",
      };
    }

    return {
      outcome: "REJECTED" as const,
      safeAutomaticSuccess: false,
      retryable: false,
      reason: "REFERENCE_BILL_NOT_FOUND",
    };
  }

  if (
    code ===
    CBMS_OFFICIAL_RESPONSE_CODES.BILL_NOT_FOUND_FOR_RETURN
  ) {
    return {
      outcome: "REJECTED" as const,
      safeAutomaticSuccess: false,
      retryable: false,
      reason: "REFERENCE_BILL_NOT_FOUND_FOR_RETURN",
    };
  }

  if (
    code === CBMS_OFFICIAL_RESPONSE_CODES.SAVE_EXCEPTION ||
    code === CBMS_OFFICIAL_RESPONSE_CODES.UNKNOWN_EXCEPTION
  ) {
    return {
      outcome: "REJECTED" as const,
      safeAutomaticSuccess: false,
      retryable: true,
      reason:
        code === CBMS_OFFICIAL_RESPONSE_CODES.SAVE_EXCEPTION
          ? "IRD_SAVE_EXCEPTION"
          : "IRD_UNKNOWN_EXCEPTION",
    };
  }

  if (
    code === CBMS_OFFICIAL_RESPONSE_CODES.CREDENTIAL_MISMATCH ||
    code === CBMS_OFFICIAL_RESPONSE_CODES.MODEL_INVALID
  ) {
    return {
      outcome: "REJECTED" as const,
      safeAutomaticSuccess: false,
      retryable: false,
      reason:
        code === CBMS_OFFICIAL_RESPONSE_CODES.CREDENTIAL_MISMATCH
          ? "IRD_CREDENTIAL_MISMATCH"
          : "IRD_MODEL_INVALID",
    };
  }

  return {
    outcome: "AMBIGUOUS" as const,
    safeAutomaticSuccess: false,
    retryable: false,
    reason: "UNDOCUMENTED_IRD_RESPONSE_CODE",
  };
}