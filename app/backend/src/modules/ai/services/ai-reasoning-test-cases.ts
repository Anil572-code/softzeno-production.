import type { AiBusinessQuery } from "./ai-reasoning-types";

export type AiReasoningTestCase = {
  name: string;
  message: string;
  expected: Partial<AiBusinessQuery>;
};

export const AI_REASONING_TEST_CASES: AiReasoningTestCase[] = [
  {
    name: "cancelled-order-count",
    message: "How many cancelled orders are there?",
    expected: {
      domain: "ORDERS",
      operation: "COUNT",
      filters: { statuses: ["CANCELLED"] },
    },
  },
  {
    name: "cancelled-order-today-count",
    message: "How many cancelled orders are there till now?",
    expected: {
      domain: "ORDERS",
      operation: "COUNT",
      filters: {
        statuses: ["CANCELLED"],
        dateReference: "today so far",
      },
    },
  },
  {
    name: "corrected-bill-list",
    message: "Show corrected bills",
    expected: {
      domain: "BILLS",
      operation: "LIST",
      filters: { corrected: true, dateReference: "today" },
    },
  },
  {
    name: "customer-account-count",
    message: "How many customer accounts are there?",
    expected: {
      domain: "LEDGER",
      operation: "COUNT",
      filters: { accountType: "CUSTOMER" },
    },
  },
  {
    name: "first-order",
    message: "What is the first order?",
    expected: { domain: "ORDERS", operation: "DETAIL" },
  },
  {
    name: "first-item-sold",
    message: "What was the first item sold?",
    expected: { domain: "ORDER_ITEMS", operation: "DETAIL" },
  },
  {
    name: "vat-today",
    message: "How much VAT is collected till now?",
    expected: {
      domain: "IRD",
      operation: "COUNT",
      filters: {
        metric: "VAT_COLLECTED",
        dateReference: "today so far",
      },
    },
  },
];
