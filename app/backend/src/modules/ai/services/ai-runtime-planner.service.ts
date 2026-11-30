import { Injectable } from '@nestjs/common';
import type { AiResolvedEntities, AiRuntimePlan, AiRuntimeState, AiRuntimeToolName, AiRuntimeMode } from './ai-runtime-types';

@Injectable()
export class AiRuntimePlannerService {
  private normalize(message: string) {
    return String(message || '')
      .toLowerCase()
      .replace(/[?.!,]+/g, ' ')
      .replace(/[^a-z0-9\s'-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  plan(message: string, entities: AiResolvedEntities, state: AiRuntimeState): AiRuntimePlan {
    const text = this.normalize(message);
    const tableName = entities.tableName || state.lastTableName || null;
    const areaName = entities.areaName || state.lastAreaName || null;
    const inventoryItemName = entities.inventoryItemName || state.lastInventoryItemName || null;

    const pending = this.resolvePending(text, entities, state);
    if (pending) return pending;

    if (entities.correction && text.split(' ').length <= 3 && entities.correction.confidence < 0.83) {
      return this.clarify(`Do you mean "${entities.correction.to}"?`, [entities.correction.to, 'No, something else'], {
        pendingClarification: {
          type: 'CONFIRM_CORRECTION',
          entity: entities.correction.from,
          normalizedEntity: entities.correction.to,
          options: [entities.correction.to, 'something else'],
          question: `Do you mean "${entities.correction.to}"?`,
          createdAt: new Date().toISOString(),
        },
      }, 'low-confidence-correction');
    }

    if (this.isOrderWorkflowQuestion(text)) {
      return this.direct(this.orderTakingAnswer(), 'order-taking-guidance', {
        lastModule: 'Orders',
        lastIntent: 'order_taking_guidance',
        pendingClarification: null,
      });
    }

    if (this.isTakeawayOrderQuestion(text)) {
      return this.run('order_summary', 'BUSINESS_DATA', 'takeaway-order-summary', 0.92, entities, {
        lastModule: 'Orders',
        lastIntent: 'takeaway_order_summary',
        pendingClarification: null,
      });
    }

    if (this.isOrderMenuQuestion(text)) {
      return this.orderIntentClarification();
    }

    if (this.isLedgerListQuestion(text)) {
      return this.run('ledger_summary', 'BUSINESS_DATA', 'ledger-account-list', 0.92, entities, {
        lastModule: 'Ledger',
        lastIntent: 'ledger_account_list',
        pendingClarification: null,
      });
    }

    if (this.isLedgerMenuQuestion(text)) {
      return this.ledgerIntentClarification();
    }

    if (this.isBusinessReasoningQuestion(text)) {
      return this.run('business_reasoning', 'BUSINESS_DATA', 'business-reasoning', 0.92, entities, {
        lastIntent: 'business_reasoning',
        pendingClarification: null,
      });
    }

    if (this.isCorrectedBillQuestion(text)) {
      return this.run('corrected_bill_summary', 'BUSINESS_DATA', 'corrected-bill-summary', 0.93, entities, {
        lastIntent: 'corrected_bill_summary',
        pendingClarification: null,
      });
    }

    if (this.isBillSummaryQuestion(text)) {
      return this.run('bill_summary', 'BUSINESS_DATA', 'bill-summary', 0.92, entities, {
        lastIntent: 'bill_summary',
        pendingClarification: null,
      });
    }

    if (this.hasTableOnly(text, entities)) return this.tableIntentClarification(entities.tableName || tableName || null);

    if (tableName && /\b(paid|payment|pay|settled|due|balance)\b/.test(text)) {
      return this.run('payment_status_lookup', 'BUSINESS_DATA', 'table-payment-status', 0.94, entities, {
        lastTableName: tableName,
        lastBillTableName: tableName,
        lastIntent: 'payment_status_lookup',
      });
    }

    if (tableName && /\b(bill|invoice|amount|total|receipt)\b/.test(text)) {
      return this.run('table_bill_lookup', 'BUSINESS_DATA', 'table-bill', 0.95, entities, {
        lastTableName: tableName,
        lastBillTableName: tableName,
        lastIntent: 'table_bill_lookup',
      });
    }

    if (tableName && /\b(order|orders|running|items|kot|bot)\b/.test(text)) {
      return this.run('order_lookup', 'BUSINESS_DATA', 'table-orders', 0.92, entities, {
        lastTableName: tableName,
        lastIntent: 'order_lookup',
      });
    }

    if (tableName && /\b(status|table|seat|seats|capacity|occupied|free|available|detail|details|happening|where|location)\b/.test(text)) {
      return this.run('table_detail', 'BUSINESS_DATA', 'table-detail', 0.94, entities, {
        lastTableName: tableName,
        lastIntent: 'table_detail',
      });
    }

    if (/\b(top selling|best selling|most selling|most sold|most ordered|highest selling|fast moving|sold most|popular item|top item|items sold|item sales)\b/.test(text)) {
      return this.run('top_selling_items', 'BUSINESS_DATA', 'top-items', 0.93, entities, { lastIntent: 'top_selling_items' });
    }

    if (/\b(sale|sales|revenue|earning|income|business summary|sales record|sale record)\b/.test(text)) {
      return this.run('sales_summary', 'BUSINESS_DATA', 'sales-summary', 0.9, entities, { lastIntent: 'sales_summary' });
    }

    if (this.isLedgerDueQuestion(text)) {
      return this.run('ledger_due_summary', 'BUSINESS_DATA', 'ledger-due-summary', 0.92, entities, {
        lastModule: 'Ledger',
        lastIntent: 'ledger_due_summary',
      });
    }

    if (this.isLedgerSummaryQuestion(text)) {
      return this.run('ledger_summary', 'BUSINESS_DATA', 'ledger-summary', 0.9, entities, {
        lastModule: 'Ledger',
        lastIntent: 'ledger_summary',
      });
    }

    if (this.isRestockQuestion(text, inventoryItemName)) {
      return this.run('inventory_restock_suggestion', 'BUSINESS_DATA', 'inventory-restock-suggestion', 0.91, { ...entities, inventoryItemName }, {
        lastModule: 'Inventory',
        lastInventoryItemName: inventoryItemName,
        lastIntent: 'inventory_restock_suggestion',
      });
    }

    if (this.isTableFilterQuestion(text)) {
      return this.run('table_filter_summary', 'BUSINESS_DATA', 'table-filter-summary', 0.93, entities, {
        lastAreaName: areaName,
        lastIntent: 'table_filter_summary',
      });
    }

    if (this.isAreaComparisonQuestion(text)) {
      return this.run('floor_area_comparison', 'BUSINESS_DATA', 'floor-area-comparison', 0.92, entities, {
        lastIntent: 'floor_area_comparison',
      });
    }

    if (/\b(how many|count|number of|free|occupied|billed|reserved)\b.*\b(table|tables)\b/.test(text) && !areaName) {
      return this.run('table_status', 'BUSINESS_DATA', 'table-status', 0.9, entities, { lastIntent: 'table_status' });
    }

    if (areaName || /\b(area|areas|hall|floor|ground|main|vip|lounge)\b/.test(text)) {
      return this.run('floor_area_summary', 'BUSINESS_DATA', 'floor-area', 0.88, entities, {
        lastAreaName: areaName,
        lastIntent: 'floor_area_summary',
      });
    }

    if (/\b(low stock|stock low|out of stock|restock|refill|inventory risk)\b/.test(text)) {
      return this.run('low_stock', 'BUSINESS_DATA', 'low-stock', 0.95, entities, { lastIntent: 'low_stock' });
    }

    if (/\b(stock|stocks|inventory|available stock|remaining stock)\b/.test(text)) {
      if (inventoryItemName) {
        return this.run('inventory_item_lookup', 'BUSINESS_DATA', 'inventory-item', 0.9, { ...entities, inventoryItemName }, {
          lastModule: 'Inventory',
          lastInventoryItemName: inventoryItemName,
          lastIntent: 'inventory_item_lookup',
        });
      }
      if (/\b(all|available|summary|total|show|list)\b/.test(text)) {
        return this.run('inventory_summary', 'BUSINESS_DATA', 'inventory-summary', 0.82, entities, { lastModule: 'Inventory', lastIntent: 'inventory_summary' });
      }
      return this.clarify('What stock information do you want?', ['Low stock items', 'All available stock summary', 'Specific item stock, like chicken', 'Stock movement guidance'], {
        pendingClarification: {
          type: 'STOCK_INTENT',
          options: ['low stock', 'stock summary', 'specific item', 'stock movement'],
          question: 'What stock information do you want?',
          createdAt: new Date().toISOString(),
        },
      }, 'stock-clarification');
    }

    if (/\b(cash|collection|collections|payment summary|cash drawer|cash in|cash out|mismatch)\b/.test(text)) {
      if (text === 'cash' || text === 'payments') {
        return this.clarify('What cash or payment information do you want?', ['Cash summary', 'Today collection', 'Cash mismatch', 'Cash in/out guidance'], {
          pendingClarification: {
            type: 'GENERAL_CHOICE',
            options: ['cash summary', 'today collection', 'cash mismatch', 'cash in/out guidance'],
            question: 'What cash or payment information do you want?',
            createdAt: new Date().toISOString(),
          },
        }, 'cash-clarification');
      }
      return this.run('cash_summary', 'BUSINESS_DATA', 'cash-summary', 0.88, entities, { lastIntent: 'cash_summary' });
    }

    if (this.isClearBillLookup(text)) return this.run('bill_search', 'BUSINESS_DATA', 'bill-search', 0.88, entities, { lastIntent: 'bill_search' });

    if (/\b(audit|staff activity|who voided|staff log|suspicious)\b/.test(text)) {
      return this.run('staff_activity', 'BUSINESS_DATA', 'staff-activity', 0.85, entities, { lastIntent: 'staff_activity' });
    }

    if (entities.moduleKey === 'pos' || /\b(pos|kot|bot|point of sale)\b/.test(text)) {
      return this.direct(this.posAnswer(), 'pos-overview', { lastModule: 'POS', lastIntent: 'pos_overview' });
    }

    if ((entities.moduleKey === 'menu' || /\b(menu|mneu|items|category|categories)\b/.test(text)) && !this.isBusinessItemMetric(text)) {
      if (entities.menuCategoryName) return this.run('menu_category_summary', 'BUSINESS_DATA', 'menu-category', 0.86, entities, { lastModule: 'Menu', lastIntent: 'menu_category_summary' });
      return this.run('menu_summary', 'BUSINESS_DATA', 'menu-summary', 0.82, entities, { lastModule: 'Menu', lastIntent: 'menu_summary' });
    }

    if (text.length <= 20) {
      return this.clarify('I need a little more detail. What do you want to check?', ['Tables', 'Bills', 'Orders', 'Stock', 'Cash', 'Menu', 'Reports', 'Settings'], {
        pendingClarification: {
          type: 'GENERAL_CHOICE',
          options: ['tables', 'bills', 'orders', 'stock', 'cash', 'menu', 'reports', 'settings'],
          question: 'What do you want to check?',
          createdAt: new Date().toISOString(),
        },
      }, 'short-message-clarification');
    }

    return this.direct([
      'I can help with Softzeno workflows and permitted business data.',
      '',
      'Please ask in a little more detail, for example:',
      '- Check A-1 table',
      '- Show low stock items',
      '- What is the bill in T-11?',
      '- How many free tables are in Ground Floor?',
    ].join('\n'), 'general-fallback', { pendingClarification: null });
  }

  private resolvePending(text: string, entities: AiResolvedEntities, state: AiRuntimeState): AiRuntimePlan | null {
    const pending = state.pendingClarification;
    if (!pending) return null;
    const yes = /^(yes|yeah|yep|ok|okay|sure|correct|right)$/i.test(text);

    if (pending.type === 'CONFIRM_CORRECTION') {
      if (yes && pending.normalizedEntity) {
        const normalized = this.normalize(pending.normalizedEntity);
        if (/\b(table|tables)\b/.test(normalized)) return this.run('table_status', 'BUSINESS_DATA', 'confirmed-table', 0.85, entities, { pendingClarification: null });
        if (/\b(pos)\b/.test(normalized)) return this.direct(this.posAnswer(), 'confirmed-pos', { lastModule: 'POS', pendingClarification: null });
        if (/\b(menu)\b/.test(normalized)) return this.run('menu_summary', 'BUSINESS_DATA', 'confirmed-menu', 0.85, entities, { lastModule: 'Menu', pendingClarification: null });
        if (/\b(stock|inventory)\b/.test(normalized)) return this.run('inventory_summary', 'BUSINESS_DATA', 'confirmed-stock', 0.85, entities, { lastModule: 'Inventory', pendingClarification: null });
      }
      return this.clarify('Please write the word or module you mean, for example table, POS, menu, stock, or bill.', ['table', 'POS', 'menu', 'stock', 'bill'], { pendingClarification: null }, 'correction-not-confirmed');
    }

    if (pending.type === 'TABLE_INTENT') {
      const tableName = pending.normalizedEntity || state.lastTableName || entities.tableName || null;
      if (/\b(status|detail|details|seat|seats|capacity|where|location)\b/.test(text)) return this.run('table_detail', 'BUSINESS_DATA', 'pending-table-detail', 0.9, { ...entities, tableName }, { lastTableName: tableName, pendingClarification: null });
      if (/\b(bill|invoice|amount|total)\b/.test(text)) return this.run('table_bill_lookup', 'BUSINESS_DATA', 'pending-table-bill', 0.9, { ...entities, tableName }, { lastTableName: tableName, lastBillTableName: tableName, pendingClarification: null });
      if (/\b(order|orders|running|items)\b/.test(text)) return this.run('order_lookup', 'BUSINESS_DATA', 'pending-table-orders', 0.9, { ...entities, tableName }, { lastTableName: tableName, pendingClarification: null });
      if (yes) return this.tableIntentClarification(tableName, 'Please choose one option for the table.');
      return this.tableIntentClarification(tableName);
    }

    if (pending.type === 'STOCK_INTENT') {
      if (/\blow\b/.test(text)) return this.run('low_stock', 'BUSINESS_DATA', 'pending-low-stock', 0.9, entities, { pendingClarification: null });
      if (/\b(summary|all|available|stock)\b/.test(text)) return this.run('inventory_summary', 'BUSINESS_DATA', 'pending-stock-summary', 0.86, entities, { pendingClarification: null });
      if (entities.inventoryItemName) return this.run('inventory_item_lookup', 'BUSINESS_DATA', 'pending-stock-item', 0.86, entities, { pendingClarification: null, lastInventoryItemName: entities.inventoryItemName });
      return this.clarify('Which inventory item do you want to check?', ['Chicken stock', 'Low stock items', 'All available stock'], { pendingClarification: null }, 'pending-stock-specific');
    }

    if (pending.type === 'ORDER_INTENT') {
      const choice = this.pendingChoice(text);
      if (choice === 1 || /\b(how|take|create|new|place|guide|learn)\b/.test(text)) return this.direct(this.orderTakingAnswer(), 'pending-order-taking', { pendingClarification: null, lastModule: 'Orders', lastIntent: 'order_taking_guidance' });
      if (choice === 2 || /\b(running|current|open|table|dine|dine in|active)\b/.test(text)) return this.run('order_lookup', 'BUSINESS_DATA', 'pending-running-orders', 0.88, entities, { pendingClarification: null, lastModule: 'Orders', lastIntent: 'order_lookup' });
      if (choice === 3 || /\b(takeaway|take away|take-away)\b/.test(text)) return this.run('order_summary', 'BUSINESS_DATA', 'pending-takeaway-orders', 0.9, entities, { pendingClarification: null, lastModule: 'Orders', lastIntent: 'takeaway_order_summary' });
      if (choice === 4 || /\b(search|old|past|archive|bill|invoice)\b/.test(text)) return this.run('bill_search', 'BUSINESS_DATA', 'pending-order-bill-search', 0.84, entities, { pendingClarification: null, lastIntent: 'bill_search' });
      return this.orderIntentClarification('Please choose what you want to do with orders.');
    }

    if (pending.type === 'LEDGER_INTENT') {
      const choice = this.pendingChoice(text);
      if (choice === 1 || /\b(setup|set up|create|add|how|guide|learn)\b/.test(text)) return this.direct(this.ledgerSetupAnswer(), 'pending-ledger-setup', { pendingClarification: null, lastModule: 'Ledger', lastIntent: 'ledger_setup_guidance' });
      if (choice === 2 || /\b(show|list|all|accounts|summary|active)\b/.test(text)) return this.run('ledger_summary', 'BUSINESS_DATA', 'pending-ledger-list', 0.9, entities, { pendingClarification: null, lastModule: 'Ledger', lastIntent: 'ledger_account_list' });
      if (choice === 3 || /\b(credit|due|remaining|balance|customer)\b/.test(text)) return this.run('ledger_due_summary', 'BUSINESS_DATA', 'pending-credit-accounts', 0.9, entities, { pendingClarification: null, lastModule: 'Ledger', lastIntent: 'ledger_due_summary' });
      if (choice === 4 || /\b(highest|largest|most|max|maximum)\b/.test(text)) return this.run('ledger_due_summary', 'BUSINESS_DATA', 'pending-highest-credit', 0.9, entities, { pendingClarification: null, lastModule: 'Ledger', lastIntent: 'highest_credit_account' });
      return this.ledgerIntentClarification('Please choose what you want to do in Ledger.');
    }

    return null;
  }

  private hasTableOnly(text: string, entities: AiResolvedEntities) {
    if (!entities.tableName) return false;
    const withoutTable = text.replace(/\b[a-z]{1,3}[-\s]?\d{1,3}\b/g, '').replace(/\btable\b/g, '').trim();
    return withoutTable.length === 0;
  }

  private tableIntentClarification(tableName: string | null, prefix = `Do you want to check ${tableName || 'that table'}?`) {
    return this.clarify(prefix, ['Table status', 'Current bill', 'Running orders', 'Seats/capacity'], {
      lastTableName: tableName,
      pendingClarification: {
        type: 'TABLE_INTENT',
        entity: tableName,
        normalizedEntity: tableName,
        options: ['status', 'bill', 'orders', 'seats'],
        question: prefix,
        createdAt: new Date().toISOString(),
      },
    }, 'table-intent-clarification');
  }

  private isCorrectedBillQuestion(text: string) {
    if (this.isHowToOrDefinition(text)) return false;
    return /\b(corrected|correction|credit note|credit notes|sales return|sales returns|cn|sr)\b.*\b(bill|bills|invoice|invoices|record|records)?\b/.test(text) ||
      /\b(bill|bills|invoice|invoices)\b.*\b(corrected|correction|credit note|credit notes|sales return|sales returns|cn|sr)\b/.test(text);
  }

  private isBillSummaryQuestion(text: string) {
    if (this.isHowToOrDefinition(text)) return false;
    const billWords = /\b(bill|bills|invoice|invoices|receipt|receipts)\b/.test(text);
    if (!billWords) return false;
    if (/\b(send|show|list|all|every|total|count|number of|how many|summary|record|records|till now|until now|overall|lifetime|from start|from beginning|this month|current month|last month|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(text)) return true;
    return false;
  }

  private isBusinessReasoningQuestion(text: string) {
    return /\b(promote|promotion|suggest|recommend|tomorrow|improve sales|increase sales|grow sales|boost sales|sales going down|sale going down|why.*sales|why.*sale|reason.*sales|reason.*sale|what can we do.*sales|what should we do.*sales|business advice)\b/.test(text);
  }

  private isBusinessItemMetric(text: string) {
    return /\b(top selling|best selling|most selling|most sold|most ordered|highest selling|fast moving|sold most|popular item|top item|items sold|item sales|promote|promotion)\b/.test(text);
  }

  private isHowToOrDefinition(text: string) {
    return /\b(what is|what are|meaning|define|explain|tell me about|teach me|learn|how to|how do i|how can i|guide me|steps|process|use|create|make|setup|set up|print)\b/.test(text);
  }

  private pendingChoice(text: string) {
    const match = /^\s*(\d{1,2})\s*$/.exec(text) || /\b(\d{1,2})\b/.exec(text);
    return match ? Number(match[1]) : null;
  }

  private isOrderWorkflowQuestion(text: string) {
    return /\b(how to|how do i|how can i|guide me|teach me|tell me how|steps|process)\b.*\b(take|create|place|start|add)\b.*\b(order|orders)\b/.test(text) ||
      /\b(i wanted to know|want to know|need to know)\b.*\b(take|create|place|start|add)\b.*\b(order|orders)\b/.test(text) ||
      /\b(take|create|place|start|add)\b.*\b(order|orders)\b.*\b(how|guide|process|steps)\b/.test(text);
  }

  private isOrderMenuQuestion(text: string) {
    return /^(order|orders)$/i.test(text) || /^help me with orders?$/i.test(text) || /\b(order|orders)\b.*\b(options|help|what can|what do)\b/.test(text);
  }

  private isTakeawayOrderQuestion(text: string) {
    return /\b(takeaway|take away|take-away)\b.*\b(order|orders)\b/.test(text) ||
      /\b(order|orders)\b.*\b(takeaway|take away|take-away)\b/.test(text);
  }

  private isLedgerListQuestion(text: string) {
    return (/\b(show|list|display|view|get|give me)\b.*\b((all\s+)?ledger\s+accounts?|accounts?)\b/.test(text) && /\bledger\b/.test(text)) ||
      /\b(ledger|ledgers)\b.*\b(show|list|display|view|get|all accounts|account list|accounts?)\b/.test(text);
  }

  private isLedgerMenuQuestion(text: string) {
    return /^(ledger|ledgers)$/i.test(text) || /^help me with ledger$/i.test(text) || /\bledger\b.*\b(help|options|what can|what do)\b/.test(text);
  }

  private isLedgerDueQuestion(text: string) {
    return /\b(ledger|account|accounts)\b.*\b(remaining|due|payable|receivable|balance|payment|payments|outstanding|credit)\b/.test(text) ||
      /\b(whose|who|which|list|show)\b.*\b(payment|payments|due|remaining|balance)\b.*\b(ledger|account|accounts)\b/.test(text) ||
      /\b(credit|due|receivable|payable|outstanding)\b.*\b(account|accounts|customer|customers|holder|holders)\b/.test(text) ||
      /\b(who|whose|which)\b.*\b(highest|largest|most|maximum)\b.*\b(credit|due|balance|receivable)\b/.test(text) ||
      /\b(show|list|find)\b.*\b(credit|due|receivable|payable|outstanding)\b.*\b(account|accounts|customer|customers|holder|holders)?\b/.test(text);
  }

  private isLedgerSummaryQuestion(text: string) {
    return /\b(ledger|account|accounts)\b.*\b(how many|count|number of|active|total|summary)\b/.test(text) ||
      /\b(how many|count|number of|active|total)\b.*\b(ledger|account|accounts)\b/.test(text);
  }

  private isRestockQuestion(text: string, inventoryItemName: string | null) {
    const asksAmount = /\b(how much|what amount|amount|quantity|qty|should we add|should i add|need to add|add now|buy now|purchase now|refill now|restock now)\b/.test(text);
    const asksAction = /\b(add|buy|purchase|refill|restock)\b/.test(text);
    return Boolean(inventoryItemName && (asksAmount || asksAction));
  }

  private isTableFilterQuestion(text: string) {
    return /\b(billed|occupied|reserved|free|available)\b.*\b(table|tables)\b/.test(text) ||
      /\b(table|tables)\b.*\b(billed|occupied|reserved|free|available)\b/.test(text) ||
      /^(billed tables|occupied tables|reserved tables|free tables)$/.test(text);
  }

  private isAreaComparisonQuestion(text: string) {
    return /\b(which|what)\b.*\b(area|areas|floor|hall|section)\b.*\b(more|most|highest|largest|biggest|max|maximum)\b/.test(text) ||
      /\b(area|areas|floor|hall|section)\b.*\b(more|most|highest|largest|biggest|max|maximum)\b/.test(text);
  }

  private isClearBillLookup(text: string) {
    if (this.isHowToOrDefinition(text)) return false;
    return /\b(20\d{2}[-/]\d{1,2}[-/]\d{1,2}|today|yesterday|\d{1,2}(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december))\b.*\b(bill|bills|invoice|invoices|receipt|receipts)\b/.test(text) ||
      /\b(find|search|open|reprint)\b.*\b(bill|bills|invoice|invoices|receipt|receipts)\b/.test(text);
  }

  private run(tool: AiRuntimeToolName, mode: AiRuntimeMode, reason: string, confidence: number, entities: AiResolvedEntities, statePatch: Partial<AiRuntimeState>): AiRuntimePlan {
    return { action: 'RUN_TOOL', tool, mode, reason, confidence, entities, statePatch };
  }

  private direct(answer: string, reason: string, statePatch: Partial<AiRuntimeState>): AiRuntimePlan {
    return { action: 'DIRECT_ANSWER', tool: 'none', mode: 'GENERAL', reason, confidence: 0.9, answer, statePatch };
  }

  private clarify(question: string, options: string[], statePatch: Partial<AiRuntimeState>, reason: string): AiRuntimePlan {
    return {
      action: 'ASK_CLARIFICATION',
      tool: 'none',
      mode: 'HELP',
      reason,
      confidence: 0.86,
      clarification: [question, '', 'Options:', ...options.map((option, index) => `${index + 1}. ${option}`)].join('\n'),
      options,
      statePatch,
    };
  }

  private orderIntentClarification(prefix = 'What do you want to do with orders?') {
    return this.clarify(prefix, ['Learn how to take an order', 'See running table orders', 'See take-away orders', 'Search old order bills'], {
      pendingClarification: {
        type: 'ORDER_INTENT',
        options: ['how to take order', 'running table orders', 'take-away orders', 'old order bills'],
        question: prefix,
        createdAt: new Date().toISOString(),
      },
      lastModule: 'Orders',
      lastIntent: 'order_menu',
    }, 'order-intent-clarification');
  }

  private ledgerIntentClarification(prefix = 'What do you want to do in Ledger?') {
    return this.clarify(prefix, ['Learn ledger setup', 'Show all ledger accounts', 'Show credit/due accounts', 'Show highest credit account'], {
      pendingClarification: {
        type: 'LEDGER_INTENT',
        options: ['ledger setup', 'all ledger accounts', 'credit/due accounts', 'highest credit account'],
        question: prefix,
        createdAt: new Date().toISOString(),
      },
      lastModule: 'Ledger',
      lastIntent: 'ledger_menu',
    }, 'ledger-intent-clarification');
  }

  private orderTakingAnswer() {
    return [
      'To take an order in Softzeno POS:',
      '',
      '1. Open the POS page.',
      '2. Choose table service or take-away.',
      '3. Select the table, or create a take-away order.',
      '4. Add menu items and quantities.',
      '5. Review the cart before sending.',
      '6. Send KOT/BOT so kitchen/bar can start preparing.',
      '7. Print a provisional bill if the guest wants to review it.',
      '8. Do final billing only after payment is confirmed.',
      '',
      'Draft items do not reserve stock. KOT/BOT confirms preparation, and final billing locks the invoice.',
    ].join('\n');
  }

  private ledgerSetupAnswer() {
    return [
      'Ledger is used to track customer credit, supplier dues, staff settlements, owner accounts, and other money movement.',
      '',
      'Safe ledger setup flow:',
      '1. Open Ledger or Settings, depending on your Softzeno build.',
      '2. Choose Add Ledger Account.',
      '3. Select the account type: Customer, Supplier, Staff, Owner, or Other.',
      '4. Enter verified name, phone/PAN if needed, and opening balance only if confirmed.',
      '5. Save using an authorized role.',
      '',
      'I can read permitted ledger summaries, but I should not create or edit ledger accounts from chat.',
    ].join('\n');
  }

  private posAnswer() {
    return [
      'POS means Point of Sale.',
      '',
      'In Softzeno, POS is used to take table or take-away orders, send KOT/BOT, prepare bills, collect payments, and settle invoices.',
      '',
      'Sensitive billing actions must still be completed from the POS screen by an authorized user.',
    ].join('\n');
  }
}
