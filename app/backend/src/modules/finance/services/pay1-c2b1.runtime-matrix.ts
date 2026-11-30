import { FinanceAccountClass, FinanceNormalBalance } from "@prisma/client";
import { FINANCE_ACCOUNT_ROLES } from "../constants/finance-foundation.constants";
import {
  FINANCE_ACCOUNT_ROLE_SPECIFICATIONS,
  HOSPITALITY_COA_TEMPLATE,
} from "../constants/finance-master-data.constants";

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

export function runPay1C2B1FinanceSettlementMatrix(): void {
  const digitalRole = FINANCE_ACCOUNT_ROLES.DIGITAL_PAYMENT_CLEARING;
  const chequeRole = FINANCE_ACCOUNT_ROLES.CHEQUE_CLEARING;

  assert(digitalRole === "DIGITAL_PAYMENT_CLEARING", "Digital-payment role key failed.");
  assert(chequeRole === "CHEQUE_CLEARING", "Cheque role key failed.");

  for (const roleKey of [digitalRole, chequeRole]) {
    const specification = FINANCE_ACCOUNT_ROLE_SPECIFICATIONS[roleKey];
    assert(Boolean(specification), `Missing role specification: ${roleKey}`);
    assert(specification.accountClass === FinanceAccountClass.ASSET, `${roleKey} must be ASSET.`);
    assert(specification.normalBalance === FinanceNormalBalance.DEBIT, `${roleKey} must be DEBIT normal.`);
  }

  const digital = HOSPITALITY_COA_TEMPLATE.find(
    (account) => account.roleKey === digitalRole,
  );
  const cheque = HOSPITALITY_COA_TEMPLATE.find(
    (account) => account.roleKey === chequeRole,
  );

  assert(Boolean(digital), "Digital Payment Clearing template account missing.");
  assert(Boolean(cheque), "Cheque Clearing template account missing.");
  assert(digital?.code === "1135", "Digital Payment Clearing code must be 1135.");
  assert(cheque?.code === "1145", "Cheques in Hand code must be 1145.");
  assert(digital?.parentCode === "1100", "Digital Payment Clearing parent must be Current Assets.");
  assert(cheque?.parentCode === "1100", "Cheques in Hand parent must be Current Assets.");
  assert(digital?.allowManualPosting === false, "Digital Payment Clearing must reject manual posting.");
  assert(cheque?.allowManualPosting === false, "Cheques in Hand must reject manual posting.");

  const roleCount = Object.keys(FINANCE_ACCOUNT_ROLES).length;
  const specCount = Object.keys(FINANCE_ACCOUNT_ROLE_SPECIFICATIONS).length;
  assert(roleCount === specCount, `Finance role/specification count mismatch: ${roleCount}/${specCount}.`);
}
