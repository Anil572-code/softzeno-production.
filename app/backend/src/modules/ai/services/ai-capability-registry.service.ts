import { Injectable } from "@nestjs/common";
import type {
  AiBusinessQuery,
  AiCapabilityDefinition,
} from "./ai-reasoning-types";

@Injectable()
export class AiCapabilityRegistryService {
  private readonly capabilities: AiCapabilityDefinition[] = [
    {
      name: "query_orders",
      domain: "ORDERS",
      operations: ["COUNT", "LIST", "DETAIL", "RANK", "SUMMARY"],
      supportedFilters: ["dateReference", "statuses"],
      permissionTool: "order_lookup",
      expectedEvidence: ["count", "rows", "record"],
    },
    {
      name: "query_order_items",
      domain: "ORDER_ITEMS",
      operations: ["COUNT", "LIST", "DETAIL", "RANK"],
      supportedFilters: ["dateReference", "statuses"],
      permissionTool: "order_lookup",
      expectedEvidence: ["count", "rows", "record"],
    },
    {
      name: "query_bills",
      domain: "BILLS",
      operations: ["COUNT", "LIST", "DETAIL", "RANK", "SUMMARY"],
      supportedFilters: ["dateReference", "statuses", "corrected"],
      permissionTool: "bill_search",
      expectedEvidence: ["count", "rows", "record", "grandTotal"],
    },
    {
      name: "query_ledger_accounts",
      domain: "LEDGER",
      operations: ["COUNT", "LIST", "DETAIL", "RANK", "SUMMARY"],
      supportedFilters: ["accountType", "statuses"],
      permissionTool: "ledger_summary",
      expectedEvidence: ["count", "rows", "record"],
    },
    {
      name: "query_fiscal_records",
      domain: "IRD",
      operations: ["COUNT", "SUMMARY"],
      supportedFilters: ["dateReference", "metric"],
      permissionTool: "bill_search",
      expectedEvidence: ["invoiceCount", "vatAmount", "taxableAmount"],
    },
  ];

  resolve(query: AiBusinessQuery) {
    return (
      this.capabilities.find(
        (entry) =>
          entry.domain === query.domain &&
          entry.operations.includes(query.operation),
      ) || null
    );
  }

  list() {
    return this.capabilities.map((entry) => ({ ...entry }));
  }
}
