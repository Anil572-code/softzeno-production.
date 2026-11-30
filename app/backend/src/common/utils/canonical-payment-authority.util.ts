import {
  PaymentChannel,
  PaymentMethod,
} from '@prisma/client';

export type CanonicalTenderMethod =
  | 'Cash'
  | 'Card'
  | 'DigitalPayment'
  | 'BankTransfer'
  | 'Cheque';

export type CanonicalPaymentDisposition =
  | 'TENDER'
  | 'RECEIVABLE'
  | 'RECEIPT_SUMMARY';

export type CanonicalSettlementClass =
  | 'CASH'
  | 'PROCESSOR_CLEARING'
  | 'BANK_DIRECT'
  | 'CHEQUE_CLEARING'
  | 'RECEIVABLE'
  | 'RECEIPT_SUMMARY';

export interface CanonicalPaymentSemantics {
  inputMethod: PaymentMethod;
  canonicalMethod: CanonicalTenderMethod | null;
  channel: PaymentChannel | null;
  disposition: CanonicalPaymentDisposition;
  settlementClass: CanonicalSettlementClass;
  legacyMethod: boolean;
}

function requireDigitalChannel(
  channel: PaymentChannel | null | undefined,
): PaymentChannel | null {
  return channel ?? null;
}

export function canonicalPaymentSemantics(
  method: PaymentMethod,
  channel?: PaymentChannel | null,
): CanonicalPaymentSemantics {
  switch (method) {
    case PaymentMethod.Cash:
      return {
        inputMethod: method,
        canonicalMethod: 'Cash',
        channel: channel ?? PaymentChannel.CashDrawer,
        disposition: 'TENDER',
        settlementClass: 'CASH',
        legacyMethod: false,
      };

    case PaymentMethod.Card:
      return {
        inputMethod: method,
        canonicalMethod: 'Card',
        channel: channel ?? PaymentChannel.CardTerminal,
        disposition: 'TENDER',
        settlementClass: 'PROCESSOR_CLEARING',
        legacyMethod: false,
      };

    case PaymentMethod.QR:
      return {
        inputMethod: method,
        canonicalMethod: 'DigitalPayment',
        channel: PaymentChannel.QR,
        disposition: 'TENDER',
        settlementClass: 'PROCESSOR_CLEARING',
        legacyMethod: true,
      };

    case PaymentMethod.DigitalPayment:
      return {
        inputMethod: method,
        canonicalMethod: 'DigitalPayment',
        channel: requireDigitalChannel(channel),
        disposition: 'TENDER',
        settlementClass: 'PROCESSOR_CLEARING',
        legacyMethod: false,
      };

    case PaymentMethod.BankTransfer:
      return {
        inputMethod: method,
        canonicalMethod: 'BankTransfer',
        channel: channel ?? null,
        disposition: 'TENDER',
        settlementClass: 'BANK_DIRECT',
        legacyMethod: false,
      };

    case PaymentMethod.Cheque:
      return {
        inputMethod: method,
        canonicalMethod: 'Cheque',
        channel: channel ?? PaymentChannel.Cheque,
        disposition: 'TENDER',
        settlementClass: 'CHEQUE_CLEARING',
        legacyMethod: false,
      };

    case PaymentMethod.Credit:
      return {
        inputMethod: method,
        canonicalMethod: null,
        channel: null,
        disposition: 'RECEIVABLE',
        settlementClass: 'RECEIVABLE',
        legacyMethod: false,
      };

    case PaymentMethod.Mixed:
      return {
        inputMethod: method,
        canonicalMethod: null,
        channel: null,
        disposition: 'RECEIPT_SUMMARY',
        settlementClass: 'RECEIPT_SUMMARY',
        legacyMethod: false,
      };
  }
}

export function isCanonicalReceivedTender(
  semantics: CanonicalPaymentSemantics,
): boolean {
  return semantics.disposition === 'TENDER';
}

export function isLegacyQrPaymentMethod(
  method: PaymentMethod,
): boolean {
  return method === PaymentMethod.QR;
}
