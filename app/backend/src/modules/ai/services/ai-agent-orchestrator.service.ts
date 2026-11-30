import { Injectable } from '@nestjs/common';
import { SoftzenoAiUser, AiPermissionService, AiToolKey } from './ai-permission.service';
import { AiHelpDocsService } from './ai-help-docs.service';
import { AiToolsService } from './ai-tools.service';
import { AiSemanticPlannerService, AiSemanticPlan } from './ai-semantic-planner.service';
import { AiSuggestionService } from './ai-suggestion.service';

export type AiAgentOrchestratorResult = {
  answer: string;
  mode: 'HELP' | 'GENERAL' | 'SAFETY' | 'BUSINESS_DATA';
  restricted?: boolean;
  sources: unknown[];
  suggestedQuestions: string[];
  metadata: unknown;
  logStatus: 'SUCCESS' | 'SKIPPED' | 'DENIED' | 'FAILED';
};

@Injectable()
export class AiAgentOrchestratorService {
  constructor(
    private readonly semanticPlanner: AiSemanticPlannerService,
    private readonly permissions: AiPermissionService,
    private readonly tools: AiToolsService,
    private readonly helpDocs: AiHelpDocsService,
    private readonly suggestions: AiSuggestionService,
  ) {}

  private readonly allowedTools: AiToolKey[] = [
    'help_docs',
    'sales_summary',
    'top_selling_items',
    'low_stock',
    'cash_summary',
    'bill_search',
    'staff_activity',
    'table_status',
    'order_lookup',
    'floor_area_summary',
    'table_detail',
    'table_bill_lookup',
    'menu_summary',
    'menu_category_summary',
  ];

  private asToolKey(value: unknown): AiToolKey | null {
    const tool = String(value || '').trim() as AiToolKey;
    return this.allowedTools.includes(tool) ? tool : null;
  }

  private formatMoney(value: unknown) {
    return `Rs. ${Number(value || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }

  private paymentMethodLabel(method: string) {
    if (method === 'DigitalPayment') return 'E-Wallet';
    if (method === 'BankTransfer') return 'Bank Transfer';
    if (method === 'QR') return 'Legacy QR';
    if (method === 'Credit') return 'Credit / Account';
    return method;
  }

  private paymentBreakdown(paymentBreakdown: Record<string, string>) {
    const entries = Object.entries(paymentBreakdown || {});
    if (!entries.length) return 'No completed payment records found for this period.';
    return entries
      .map(([method, amount]) => `${this.paymentMethodLabel(method)}: ${this.formatMoney(amount)}`)
      .join('\n');
  }

  private salesSummaryAnswer(summary: any) {
    if (!summary.invoiceCount) return `I could not find finalized sales records for ${summary.label}.`;
    return [
      `For ${summary.label}, finalized invoice sales were ${this.formatMoney(summary.grandTotal)}.`,
      '',
      `Bills: ${summary.invoiceCount}`,
      `Items sold: ${summary.itemCount}`,
      `Discount: ${this.formatMoney(summary.discountAmount)}`,
      `VAT: ${this.formatMoney(summary.vatAmount)}`,
      '',
      'Invoice-linked payment breakdown:',
      this.paymentBreakdown(summary.paymentBreakdown),
    ].join('\n');
  }

  private topSellingAnswer(summary: any) {
    if (!Array.isArray(summary.topItems) || !summary.topItems.length) {
      return `I could not find item sales records for ${summary.label}.`;
    }
    const best = summary.topItems[0];
    return [
      `Best-selling item for ${summary.label}:`,
      '',
      `${best.name} - ${best.quantity} qty - ${this.formatMoney(best.amount)}`,
      '',
      `Total finalized sales: ${this.formatMoney(summary.grandTotal)}`,
      `Bills: ${summary.invoiceCount}`,
      `Items sold: ${summary.itemCount}`,
      '',
      'Top items:',
      ...summary.topItems.map((item: any, index: number) => `${index + 1}. ${item.name} - ${item.quantity} qty - ${this.formatMoney(item.amount)}`),
    ].join('\n');
  }

  private lowStockAnswer(items: any[]) {
    if (!items.length) return 'No low-stock items were found right now.';
    return ['Low-stock items:', '', ...items.map((item, index) => `${index + 1}. ${item.name} (${item.section}) - available ${item.availableStock} ${item.unit}, low limit ${item.lowStockLimit} ${item.unit}`)].join('\n');
  }

  private cashSummaryAnswer(summary: any) {
    const hasDifference = Math.abs(Number(summary.difference || 0)) > 0.01;
    return [
      hasDifference ? `Cash drawer mismatch found for ${summary.label}: ${this.formatMoney(summary.difference)}.` : `No cash drawer mismatch is recorded for ${summary.label}.`,
      '',
      `Cash summary for ${summary.label}:`,
      '',
      `Cash collected from payments: ${this.formatMoney(summary.cashPaymentTotal)}`,
      `Total payment collections: ${this.formatMoney(summary.totalPaymentCollected)}`,
      '',
      'Payment breakdown:',
      this.paymentBreakdown(summary.paymentBreakdown),
      '',
      `Cash in: ${this.formatMoney(summary.cashIn)}`,
      `Cash out: ${this.formatMoney(summary.cashOut)}`,
      `Expected cash: ${this.formatMoney(summary.expectedCash)}`,
      `Counted cash: ${this.formatMoney(summary.countedCash)}`,
      `Difference: ${this.formatMoney(summary.difference)}`,
      '',
      `Cash sessions: ${summary.sessionCount} (${summary.openSessions} open, ${summary.closedSessions} closed)`,
    ].join('\n');
  }

  private billSearchAnswer(rows: any[]) {
    if (!rows.length) return 'I could not find matching bills for that search.';
    return ['Matching bills:', '', ...rows.map((bill, index) => `${index + 1}. ${bill.invoiceCode || bill.invoiceNumber || 'Unknown invoice'} - ${this.formatMoney(bill.grandTotal)} - ${bill.status}`)].join('\n');
  }

  private tableStatusAnswer(summary: any) {
    if (!summary?.supported) return 'Live table status is not fully connected yet.';
    if (summary.tableToken) {
      const table = Array.isArray(summary.matched) ? summary.matched[0] : null;
      if (!table) return `I could not find table ${summary.tableToken}.`;
      return [
        `Table ${table.name}`,
        `Status: ${table.status}`,
        `Area: ${table.areaName}`,
        `Seats: ${table.seats}`,
        table.activeOrder ? `Active order: #${table.activeOrder.orderNumber} (${table.activeOrder.status})${table.activeOrder.invoiceCode ? ` - Invoice ${table.activeOrder.invoiceCode}` : ''}` : 'Active order: None found',
      ].join('\n');
    }
    return [
      summary.areaName ? `Live table status for ${summary.areaName}:` : 'Live table status:',
      '',
      `Total tables: ${summary.total}`,
      `Free: ${summary.free}`,
      `Occupied: ${summary.occupied}`,
      `Billed: ${summary.billed}`,
      `Reserved: ${summary.reserved}`,
    ].join('\n');
  }

  private tableDetailAnswer(summary: any) {
    if (!summary?.found) return summary?.tableToken ? `I could not find table ${summary.tableToken}.` : 'Please mention the table name, for example T-5 or A-1.';
    const table = summary.table;
    return [
      `Table ${table.name}`,
      `Status: ${table.status}`,
      `Area: ${table.areaName}`,
      `Seats: ${table.seats}`,
      `Capacity: ${table.capacity}`,
      `Shape: ${table.shape}`,
      table.activeOrder ? `Current order: ${table.activeOrder.code} (${table.activeOrder.status}) - Rs. ${table.activeOrder.total}` : 'Current order: None found',
    ].join('\n');
  }

  private tableBillAnswer(summary: any) {
    if (!summary?.found) return summary?.tableToken ? `I could not find table ${summary.tableToken}.` : 'Please mention the table name, for example T-1 bill or A-1 bill.';
    if (!summary.order) {
      return [`Table ${summary.tableName}`, `Area: ${summary.areaName}`, `Status: ${summary.tableStatus}`, 'Current bill: No active bill/order found for this table.'].join('\n');
    }
    const order = summary.order;
    const itemLines = Array.isArray(order.items) && order.items.length
      ? order.items.map((item: any, index: number) => `${index + 1}. ${item.name} x ${item.quantity} - Rs. ${item.total}${item.status ? ` (${item.status})` : ''}`)
      : ['No order items found.'];
    return [
      `Table ${summary.tableName} bill`,
      `Area: ${summary.areaName}`,
      `Order: ${order.code}`,
      `Status: ${order.status}`,
      `Customer: ${order.customerName}`,
      order.invoiceCode ? `Invoice: ${order.invoiceCode} (${order.invoiceStatus})` : 'Invoice: Not finalized yet',
      '',
      'Items:',
      ...itemLines,
      '',
      `Current total: Rs. ${order.total}`,
    ].join('\n');
  }

  private wantsList(message: string) {
    return /\b(list|show all|all tables|table names|names)\b/i.test(message);
  }

  private floorAreaSummaryAnswer(summary: any, originalMessage = '') {
    const areas = Array.isArray(summary?.areas) ? summary.areas : [];
    if (!areas.length) return summary?.areaName ? `I could not find area matching "${summary.areaName}".` : 'No floor areas were found.';

    if (summary.areaName && areas.length === 1) {
      const area = areas[0];
      const lines = [
        `${area.name} area`,
        '',
        `Tables: ${area.tableCount}`,
        `Free: ${area.free}`,
        `Occupied: ${area.occupied}`,
        `Billed: ${area.billed}`,
        `Reserved: ${area.reserved}`,
        `Total seats: ${area.seats}`,
      ];

      if (this.wantsList(originalMessage)) {
        const tableLines = Array.isArray(area.tables) && area.tables.length
          ? area.tables.map((table: any) => `- ${table.name}: ${table.status}, ${table.seats} seats`)
          : ['No tables found in this area.'];
        lines.push('', 'Tables:', ...tableLines);
      } else {
        lines.push('', `Say "list ${area.name} tables" to see all table names.`);
      }

      return lines.join('\n');
    }

    return ['Floor areas summary:', '', `Total areas: ${summary.totalAreas}`, `Total tables: ${summary.totalTables}`, '', ...areas.map((area: any, index: number) => `${index + 1}. ${area.name} - ${area.tableCount} tables, ${area.seats} seats${area.isActive ? '' : ' (inactive)'}`)].join('\n');
  }

  private orderLookupAnswer(summary: any) {
    if (!summary?.supported) return 'Live order lookup is not fully connected yet.';
    if (summary.notFoundTable) return `I could not find table ${summary.tableToken}.`;
    const orders = Array.isArray(summary.orders) ? summary.orders : [];
    if (!orders.length) return summary.tableToken ? `No running orders found for table ${summary.tableToken}.` : 'No pending/running orders were found.';
    return [
      summary.tableToken ? `Running orders for ${summary.tableToken}:` : 'Pending/running orders:',
      '',
      ...orders.map((order: any, index: number) => {
        const itemLines = Array.isArray(order.items) && order.items.length
          ? order.items.map((item: any) => `  - ${item.name} x ${item.quantity} - Rs. ${item.total}${item.status ? ` (${item.status})` : ''}`).join('\n')
          : '  - No items found.';
        return [`${index + 1}. ${order.code} - ${order.status} - Rs. ${order.total}`, `Table: ${order.tableName}`, `Area: ${order.areaName}`, `Customer: ${order.customerName}`, 'Items:', itemLines].join('\n');
      }),
    ].join('\n\n');
  }

  private menuSummaryAnswer(summary: any) {
    return [
      summary.categoryName ? `Menu summary for ${summary.categoryName}:` : 'Menu summary:',
      '',
      `Total items: ${summary.totalItems}`,
      `Available: ${summary.availableItems}`,
      `Unavailable: ${summary.unavailableItems}`,
      `Visible in POS: ${summary.visibleInPos}`,
      `Hidden from POS: ${summary.hiddenFromPos}`,
      `Categories: ${summary.totalCategories} (${summary.activeCategories} active)`,
      `Types: ${summary.totalTypes} (${summary.activeTypes} active)`,
      `Departments: ${summary.totalDepartments} (${summary.activeDepartments} active)`,
    ].join('\n');
  }

  private menuCategorySummaryAnswer(summary: any) {
    const breakdown = Array.isArray(summary.categoryBreakdown) ? summary.categoryBreakdown.slice(0, 12) : [];
    return [
      summary.categoryName ? `Menu category summary for ${summary.categoryName}:` : 'Menu category summary:',
      '',
      `Total categories: ${summary.totalCategories}`,
      `Active categories: ${summary.activeCategories}`,
      `Total items in scope: ${summary.totalItems}`,
      '',
      ...(breakdown.length ? ['Category breakdown:', ...breakdown.map((category: any, index: number) => `${index + 1}. ${category.name} - ${category.itemCount} items${category.isActive ? '' : ' (inactive)'}`)] : ['No category breakdown found.']),
    ].join('\n');
  }

  private async executeTool(input: {
    businessId: string;
    message: string;
    plan: AiSemanticPlan;
  }) {
    const tool = this.asToolKey(input.plan.tool);
    const toolMessage = input.plan.toolMessage || input.message;
    const range = this.tools.getDateRangeFromMessage(toolMessage);

    if (!tool) {
      return {
        answer: 'I understood the request, but the selected tool is not connected yet.',
        sources: [{ tool: 'agent-orchestrator', status: 'tool-not-connected', selectedTool: input.plan.tool }],
        raw: { selectedTool: input.plan.tool },
      };
    }

    if (tool === 'sales_summary') {
      const summary = await this.tools.getSalesSummary(input.businessId, range);
      return { answer: this.salesSummaryAnswer(summary), sources: [{ tool: 'sales-summary', date: summary.exactDate, source: summary.source }], raw: summary };
    }

    if (tool === 'top_selling_items') {
      const summary = await this.tools.getSalesSummary(input.businessId, range);
      return { answer: this.topSellingAnswer(summary), sources: [{ tool: 'sales-summary', date: summary.exactDate, source: summary.source }], raw: summary };
    }

    if (tool === 'low_stock') {
      const items = await this.tools.getLowStock(input.businessId);
      return { answer: this.lowStockAnswer(items), sources: [{ tool: 'low-stock', count: items.length }], raw: items };
    }

    if (tool === 'cash_summary') {
      const summary = await this.tools.getCashSummary(input.businessId, range);
      return { answer: this.cashSummaryAnswer(summary), sources: [{ tool: 'cash-summary', date: summary.exactDate }], raw: summary };
    }

    if (tool === 'bill_search') {
      const rows = await this.tools.searchBills(input.businessId, toolMessage);
      return { answer: this.billSearchAnswer(rows), sources: [{ tool: 'bill-search', count: rows.length }], raw: rows };
    }

    if (tool === 'floor_area_summary') {
      const summary = await this.tools.getFloorAreaSummary(input.businessId, toolMessage);
      return { answer: this.floorAreaSummaryAnswer(summary, toolMessage), sources: [{ tool: 'floor-area-summary', count: summary.totalAreas }], raw: summary };
    }

    if (tool === 'table_status') {
      const summary = await this.tools.getTableStatus(input.businessId, toolMessage);
      return { answer: this.tableStatusAnswer(summary), sources: [{ tool: 'table-status', source: 'restaurant-table' }], raw: summary };
    }

    if (tool === 'table_detail') {
      const summary = await this.tools.getTableDetail(input.businessId, toolMessage);
      return { answer: this.tableDetailAnswer(summary), sources: [{ tool: 'table-detail', source: 'restaurant-table' }], raw: summary };
    }

    if (tool === 'table_bill_lookup') {
      const summary = await this.tools.getTableBillLookup(input.businessId, toolMessage);
      return { answer: this.tableBillAnswer(summary), sources: [{ tool: 'table-bill-lookup', source: 'order-items' }], raw: summary };
    }

    if (tool === 'order_lookup') {
      const summary = await this.tools.getOrderLookup(input.businessId, toolMessage);
      return { answer: this.orderLookupAnswer(summary), sources: [{ tool: 'order-lookup', source: 'active-orders' }], raw: summary };
    }

    if (tool === 'menu_summary') {
      const summary = await this.tools.getMenuSummary(input.businessId, toolMessage);
      return { answer: this.menuSummaryAnswer(summary), sources: [{ tool: 'menu-summary', source: 'menu-items' }], raw: summary };
    }

    if (tool === 'menu_category_summary') {
      const summary = await this.tools.getMenuCategorySummary(input.businessId, toolMessage);
      return { answer: this.menuCategorySummaryAnswer(summary), sources: [{ tool: 'menu-category-summary', source: 'menu-categories' }], raw: summary };
    }

    return { answer: 'That read-only tool is not connected yet.', sources: [{ tool, status: 'not-connected' }], raw: null };
  }

  async preHandle(input: {
    message: string;
    user: SoftzenoAiUser;
    businessId: string;
    conversationId?: string | null;
    pageContext?: string;
  }): Promise<AiAgentOrchestratorResult | null> {
    const plan = await this.semanticPlanner.plan(input);
    const suggestedQuestions = this.suggestions.suggestFor(plan.classification, {} as any);
    const metadataBase = { plan };

    if (plan.action === 'DIRECT_ANSWER' && plan.answer) {
      return {
        answer: plan.answer,
        mode: plan.intent === 'SAFE_ACTION_GUIDANCE' || plan.intent === 'PASSWORD_SECURITY' ? 'SAFETY' : 'GENERAL',
        restricted: false,
        sources: [{ tool: 'agent-orchestrator', type: 'semantic-direct-answer', intent: plan.intent, source: plan.source }],
        suggestedQuestions,
        metadata: metadataBase,
        logStatus: 'SUCCESS',
      };
    }

    if (plan.action === 'ASK_CLARIFICATION') {
      const answer = [
        plan.clarificationQuestion || 'I need a little more detail to help correctly.',
        plan.options?.length ? `\nOptions:\n${plan.options.map((option, index) => `${index + 1}. ${option}`).join('\n')}` : '',
      ].filter(Boolean).join('\n');

      return {
        answer,
        mode: 'HELP',
        restricted: false,
        sources: [{ tool: 'agent-orchestrator', type: 'semantic-clarification', intent: plan.intent, source: plan.source, reason: plan.reason }],
        suggestedQuestions: plan.options?.length ? plan.options : suggestedQuestions,
        metadata: metadataBase,
        logStatus: 'SKIPPED',
      };
    }

    if (plan.action === 'RUN_TOOL') {
      const tool = this.asToolKey(plan.tool);
      if (!tool) {
        return {
          answer: 'I understood your request, but this tool is not connected yet.',
          mode: 'HELP',
          restricted: false,
          sources: [{ tool: 'agent-orchestrator', status: 'tool-not-connected', selectedTool: plan.tool }],
          suggestedQuestions,
          metadata: metadataBase,
          logStatus: 'SKIPPED',
        };
      }

      if (!this.permissions.canUseTool(input.user, tool)) {
        return {
          answer: this.permissions.explainDenied(tool),
          mode: 'SAFETY',
          restricted: true,
          sources: [{ tool, status: 'denied' }],
          suggestedQuestions,
          metadata: metadataBase,
          logStatus: 'DENIED',
        };
      }

      const executed = await this.executeTool({ businessId: input.businessId, message: input.message, plan });
      return {
        answer: executed.answer,
        mode: 'BUSINESS_DATA',
        restricted: false,
        sources: executed.sources,
        suggestedQuestions,
        metadata: { ...metadataBase, toolOutput: executed.raw },
        logStatus: 'SUCCESS',
      };
    }

    return null;

  }
}