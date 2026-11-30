import {
  PaymentChannel,
  PaymentMethod,
} from '@prisma/client';

import {
  canonicalPaymentSemantics,
} from './canonical-payment-authority.util';

function assert(
  condition: boolean,
  message: string,
): void {
  if (!condition) {
    throw new Error(message);
  }
}

export function runCanonicalPaymentAuthorityMatrix(): void {
  const cash = canonicalPaymentSemantics(
    PaymentMethod.Cash,
  );
  assert(
    cash.canonicalMethod === 'Cash' &&
      cash.channel === PaymentChannel.CashDrawer &&
      cash.settlementClass === 'CASH',
    'Cash semantics failed.',
  );

  const legacyQr = canonicalPaymentSemantics(
    PaymentMethod.QR,
  );
  assert(
    legacyQr.canonicalMethod === 'DigitalPayment' &&
      legacyQr.channel === PaymentChannel.QR &&
      legacyQr.legacyMethod,
    'Legacy QR compatibility failed.',
  );

  const wallet = canonicalPaymentSemantics(
    PaymentMethod.DigitalPayment,
    PaymentChannel.Wallet,
  );
  assert(
    wallet.canonicalMethod === 'DigitalPayment' &&
      wallet.channel === PaymentChannel.Wallet &&
      !wallet.legacyMethod,
    'Digital wallet semantics failed.',
  );

  const bank = canonicalPaymentSemantics(
    PaymentMethod.BankTransfer,
    PaymentChannel.ConnectIPS,
  );
  assert(
    bank.canonicalMethod === 'BankTransfer' &&
      bank.channel === PaymentChannel.ConnectIPS &&
      bank.settlementClass === 'BANK_DIRECT',
    'Bank-transfer semantics failed.',
  );

  const cheque = canonicalPaymentSemantics(
    PaymentMethod.Cheque,
  );
  assert(
    cheque.canonicalMethod === 'Cheque' &&
      cheque.channel === PaymentChannel.Cheque &&
      cheque.settlementClass === 'CHEQUE_CLEARING',
    'Cheque semantics failed.',
  );

  const credit = canonicalPaymentSemantics(
    PaymentMethod.Credit,
  );
  assert(
    credit.canonicalMethod === null &&
      credit.disposition === 'RECEIVABLE',
    'Credit disposition failed.',
  );

  const mixed = canonicalPaymentSemantics(
    PaymentMethod.Mixed,
  );
  assert(
    mixed.canonicalMethod === null &&
      mixed.disposition === 'RECEIPT_SUMMARY',
    'Mixed receipt-summary semantics failed.',
  );
}
