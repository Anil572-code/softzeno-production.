import { Injectable } from '@nestjs/common';
import { AiToolKey } from './ai-permission.service';
import { AiIntentKey } from './ai-intent-classifier.service';

export type AiToolRegistryEntry = {
  intent: AiIntentKey;
  tool: AiToolKey | 'local_answer' | 'not_implemented';
  needsBusinessId: boolean;
  description: string;
};

@Injectable()
export class AiToolRegistryService {
  private readonly registry: AiToolRegistryEntry[] = [
    { intent: 'SALES_SUMMARY', tool: 'sales_summary', needsBusinessId: true, description: 'Summarize finalized sales for a date/range.' },
    { intent: 'TOP_SELLING_ITEMS', tool: 'top_selling_items', needsBusinessId: true, description: 'List top-selling finalized invoice items.' },
    { intent: 'PAYMENT_SUMMARY', tool: 'cash_summary', needsBusinessId: true, description: 'Summarize payment collections and cash/payment methods.' },
    { intent: 'CASH_SUMMARY', tool: 'cash_summary', needsBusinessId: true, description: 'Summarize cash drawer, opening cash, closing cash, mismatch.' },
    { intent: 'FLOOR_AREA_SUMMARY', tool: 'floor_area_summary', needsBusinessId: true, description: 'Summarize floor areas and tables inside an area.' },
    { intent: 'TABLE_STATUS', tool: 'table_status', needsBusinessId: true, description: 'Show table availability and billing status.' },
    { intent: 'TABLE_DETAIL', tool: 'table_detail', needsBusinessId: true, description: 'Show detail for a specific table.' },
    { intent: 'TABLE_BILL_LOOKUP', tool: 'table_bill_lookup', needsBusinessId: true, description: 'Show current bill/order amount for a table.' },
    { intent: 'ORDER_LOOKUP', tool: 'order_lookup', needsBusinessId: true, description: 'Find active/recent order details.' },
    { intent: 'PENDING_ORDERS', tool: 'order_lookup', needsBusinessId: true, description: 'Find pending/open/active orders.' },
    { intent: 'MENU_SUMMARY', tool: 'menu_summary', needsBusinessId: true, description: 'Summarize menu item counts and availability.' },
    { intent: 'MENU_CATEGORY_SUMMARY', tool: 'menu_category_summary', needsBusinessId: true, description: 'Summarize menu category/type/department counts.' },
    { intent: 'BILL_SEARCH', tool: 'bill_search', needsBusinessId: true, description: 'Search old bills/invoices/receipts.' },
    { intent: 'BILL_AUDIT', tool: 'bill_search', needsBusinessId: true, description: 'Find a bill so user can audit it safely.' },
    { intent: 'DOMAIN_KNOWLEDGE', tool: 'help_docs', needsBusinessId: false, description: 'Explain Softzeno modules and workflows.' },
    { intent: 'HELP', tool: 'help_docs', needsBusinessId: false, description: 'General Softzeno help.' },
    { intent: 'INVENTORY_ITEM_LOOKUP', tool: 'not_implemented', needsBusinessId: true, description: 'Needs v3.3 inventory lookup tool.' },
    { intent: 'RECIPE_LOOKUP', tool: 'not_implemented', needsBusinessId: true, description: 'Needs v3.3 recipe lookup tool.' },
    { intent: 'SUPPLIER_PAYABLES', tool: 'not_implemented', needsBusinessId: true, description: 'Needs v3.4 supplier payable tool.' },
    { intent: 'CREDIT_HOLDERS', tool: 'not_implemented', needsBusinessId: true, description: 'Needs v3.4 credit holder tool.' },
    { intent: 'BEST_SALES_DAY', tool: 'not_implemented', needsBusinessId: true, description: 'Needs v3.4 best sales day analytics.' },
  ];

  resolve(intent: AiIntentKey) {
    return this.registry.find((entry) => entry.intent === intent) || null;
  }

  list() {
    return [...this.registry];
  }
}