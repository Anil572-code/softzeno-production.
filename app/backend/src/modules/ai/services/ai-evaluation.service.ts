import { Injectable } from "@nestjs/common";
import { AiIntentKey } from "./ai-intent-classifier.service";

export type AiEvaluationCase = {
  input: string;
  expectedIntent: AiIntentKey;
  note: string;
};

@Injectable()
export class AiEvaluationService {
  readonly cases: AiEvaluationCase[] = [
    {
      input: "how to day in",
      expectedIntent: "HELP",
      note: "Must use grounded Day In workflow knowledge.",
    },
    {
      input: "how in start a business day",
      expectedIntent: "HELP",
      note: "Broken English must still resolve to grounded Day In guidance.",
    },
    {
      input: "i need to check bills of yesterday",
      expectedIntent: "BILL_SEARCH",
      note: "Bill wording and date order must not fall through.",
    },
    {
      input: "How many bills are there till now?",
      expectedIntent: "BILL_SEARCH",
      note: "Till now means the current Nepal business day, not lifetime.",
    },
    {
      input: "What can we do to improve our sales?",
      expectedIntent: "SALES_SUMMARY",
      note: "Must use backend business reasoning rather than generic advice.",
    },
    {
      input: "Top selling items today",
      expectedIntent: "TOP_SELLING_ITEMS",
      note: "Top selling today should not become sales summary.",
    },
    {
      input: "june 20 top selling item",
      expectedIntent: "TOP_SELLING_ITEMS",
      note: "Month-first date must be recognized.",
    },
    {
      input: "is t-1 free",
      expectedIntent: "TABLE_STATUS",
      note: "Table status request.",
    },
    {
      input: "how many free tables are there",
      expectedIntent: "TABLE_STATUS",
      note: "Aggregate table availability.",
    },
    {
      input: "what is my role",
      expectedIntent: "CURRENT_ROLE",
      note: "Must answer from authenticated user role.",
    },
    {
      input: "what is today date",
      expectedIntent: "CURRENT_DATE_TIME",
      note: "Must not route to sales.",
    },
    {
      input: "what time is it now",
      expectedIntent: "CURRENT_DATE_TIME",
      note: "Current Nepal time.",
    },
    {
      input: "what is chicken stock",
      expectedIntent: "INVENTORY_ITEM_LOOKUP",
      note: "Future inventory lookup tool.",
    },
    {
      input: "What is momo recipe",
      expectedIntent: "RECIPE_LOOKUP",
      note: "Future recipe lookup tool.",
    },
    {
      input: "How many orderss are pending",
      expectedIntent: "PENDING_ORDERS",
      note: "Typo tolerance for orders.",
    },
    {
      input: "what was opening cash today",
      expectedIntent: "CASH_SUMMARY",
      note: "Cash summary detail.",
    },
    {
      input: "list of supplier that needs to be paid",
      expectedIntent: "SUPPLIER_PAYABLES",
      note: "Future ledger payable tool.",
    },
    {
      input: "remaining credit holders names",
      expectedIntent: "CREDIT_HOLDERS",
      note: "Future ledger receivable tool.",
    },
    {
      input: "which day had the best sales",
      expectedIntent: "BEST_SALES_DAY",
      note: "Future analytics tool.",
    },
    {
      input: "is softzeno IRD certified",
      expectedIntent: "IRD_COMPLIANCE_INFO",
      note: "Must answer safely, no false certification claim.",
    },
  ];
}
