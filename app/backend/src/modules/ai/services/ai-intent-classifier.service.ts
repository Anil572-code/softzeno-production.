import { Injectable } from '@nestjs/common';
import { AiEntityExtractorService, AiExtractedEntities } from './ai-entity-extractor.service';

export type AiIntentKey =
  | 'GREETING'
  | 'IDENTITY'
  | 'AGENT_CAPABILITIES'
  | 'READ_ONLY_INFO'
  | 'PASSWORD_SECURITY'
  | 'CURRENT_ROLE'
  | 'CURRENT_DATE_TIME'
  | 'DOMAIN_KNOWLEDGE'
  | 'SALES_SUMMARY'
  | 'TOP_SELLING_ITEMS'
  | 'PAYMENT_SUMMARY'
  | 'CASH_SUMMARY'
  | 'TABLE_STATUS'
  | 'TABLE_DETAIL'
  | 'TABLE_BILL_LOOKUP'
  | 'FLOOR_AREA_SUMMARY'
  | 'ORDER_LOOKUP'
  | 'PENDING_ORDERS'
  | 'MENU_SUMMARY'
  | 'MENU_CATEGORY_SUMMARY'
  | 'INVENTORY_ITEM_LOOKUP'
  | 'RECIPE_LOOKUP'
  | 'SUPPLIER_PAYABLES'
  | 'CREDIT_HOLDERS'
  | 'BILL_SEARCH'
  | 'BILL_AUDIT'
  | 'SAFE_ACTION_GUIDANCE'
  | 'BEST_SALES_DAY'
  | 'IRD_COMPLIANCE_INFO'
  | 'HELP'
  | 'CLARIFICATION';

export type AiClassifiedIntent = {
  intent: AiIntentKey;
  confidence: number;
  entities: AiExtractedEntities;
  reason: string;
};

@Injectable()
export class AiIntentClassifierService {
  constructor(private readonly entities: AiEntityExtractorService) {}

  classify(message: string): AiClassifiedIntent {
    const entities = this.entities.extract(message);
    const text = entities.normalizedText;
    const result = (intent: AiIntentKey, confidence: number, reason: string): AiClassifiedIntent => ({ intent, confidence, entities, reason });

    if (!text || text.length <= 2) return result('CLARIFICATION', 0.8, 'too-short');

    if (/^(hi|hello|hey|namaste|namaskar|greetings)\b/.test(text) || /\b(how are you|are you fine|are you ok)\b/.test(text)) {
      return result('GREETING', 0.94, entities.corrected ? 'greeting-fuzzy' : 'greeting');
    }

    if (/^(agent|softzeno ai)$/.test(text) || /\b(who are you|what are you|your name|softzeno ai|ai agent)\b/.test(text)) {
      return result('IDENTITY', 0.95, 'identity');
    }

    if (/\b(what can you do|how can you help|how will you assist|how do you assist|how will you help|capabilities|features of ai|what do you do)\b/.test(text)) {
      return result('AGENT_CAPABILITIES', 0.94, 'capabilities');
    }

    if (/\b(read only|can you change|can you edit|can you modify|can you delete|can you void directly)\b/.test(text)) {
      return result('READ_ONLY_INFO', 0.94, 'read-only');
    }

    if (/\b(password|my password|show password|forgot password)\b/.test(text)) {
      return result('PASSWORD_SECURITY', 0.96, 'password-security');
    }

    if (/\b(what is my role|my role|which role am i|who am i logged in as)\b/.test(text)) {
      return result('CURRENT_ROLE', 0.95, 'current-role');
    }

    if (/\b(what is today date|today date|current date|what day is today|what time|time now|current time)\b/.test(text)) {
      return result('CURRENT_DATE_TIME', 0.94, 'date-time');
    }

    if (/\b(how|how to|guide|explain|steps|process)\b.*\b(void|delete|refund|settle|open cash drawer|close cash drawer)\b/.test(text)) {
      return result('SAFE_ACTION_GUIDANCE', 0.91, 'safe-action-guidance');
    }

    if (/\b(can you audit|audit)\b.*\b(bill|invoice)\b/.test(text)) {
      return result('BILL_AUDIT', 0.88, 'bill-audit');
    }

    if (/\b(have they paid|is it paid|is this paid|bill paid|paid the bill|payment status|has paid)\b/.test(text)) {
      return result('TABLE_BILL_LOOKUP', 0.82, 'bill-payment-follow-up');
    }

    if (entities.tableCode && /\b(bill|amount|total|balance|due|invoice|paid|payment)\b/.test(text)) {
      return result('TABLE_BILL_LOOKUP', 0.95, 'table-bill');
    }

    if (entities.tableCode && (/^(?:[a-z]{1,3}[- ]?\d{1,3})$/.test(text) || /\b(status|seat|seats|capacity|detail|free|available|occupied|billed|reserved)\b/.test(text))) {
      return result('TABLE_DETAIL', 0.94, 'table-detail');
    }

    if (/\b(how many|count|number of|show|list|tell me about)\b.*\b(area|areas|hall|floor|floors)\b/.test(text) || (entities.areaName && /\b(table|tables|area|hall|floor|free|billed|occupied|reserved)\b/.test(text))) {
      return result('FLOOR_AREA_SUMMARY', 0.92, 'floor-area');
    }

    if (/\b(how many|count|number of|show|list|free|occupied|billed|reserved|available)\b.*\b(table|tables)\b/.test(text) || /\b(table|tables)\b.*\b(free|occupied|billed|reserved|status|available)\b/.test(text)) {
      return result('TABLE_STATUS', 0.93, 'table-status');
    }

    if (/\b(pending|open|active|running)\b.*\b(order|orders)\b/.test(text) || /\b(order|orders)\b.*\b(pending|open|active|running)\b/.test(text)) {
      return result('PENDING_ORDERS', 0.9, 'pending-orders');
    }

    if (/\b(order|orders|items|current order)\b.*\b([a-z]{1,3}[- ]?\d{1,3}|table)\b/.test(text) || /\b(tell me|show|find|open|running)\b.*\b(order|orders)\b/.test(text)) {
      return result('ORDER_LOOKUP', 0.9, 'order-lookup');
    }

    if (/\b(menu category|menu categories|categories|departments|types)\b/.test(text) || (entities.categoryName && /\b(how many|count|menu|items)\b/.test(text))) {
      return result('MENU_CATEGORY_SUMMARY', 0.9, 'menu-category-summary');
    }

    if (/\b(menu item|menu items|menu count|how many menu|total menu|available menu|unavailable menu)\b/.test(text)) {
      return result('MENU_SUMMARY', 0.92, 'menu-summary');
    }

    if (/\b(show|list|all|available|current|total)\b.*\bstock\b/.test(text) || /\bstock\b.*\b(show|list|all|available|current|total)\b/.test(text)) {
      return result('INVENTORY_ITEM_LOOKUP', 0.84, 'inventory-stock-list');
    }

    if (/\bstock\b/.test(text) && entities.itemName) {
      return result('INVENTORY_ITEM_LOOKUP', 0.86, 'inventory-item');
    }

    if (/\b(recipe|mapping|ingredient|ingredients)\b/.test(text) && (entities.itemName || /\b(recipe mapping|map recipe)\b/.test(text))) {
      return result('RECIPE_LOOKUP', 0.86, 'recipe-lookup');
    }

    if (/\b(top selling|best selling|best seller|most selling|most sold|most ordered|highest selling|fast moving|popular item|top item|best item|all time best)\b/.test(text)) {
      return result('TOP_SELLING_ITEMS', 0.94, 'top-selling');
    }

    if (/\b(best sales day|highest sales day|which day had the best sales|best sale day)\b/.test(text)) {
      return result('BEST_SALES_DAY', 0.9, 'best-sales-day');
    }

    if (/\b(sale|sales|revenue|earning|income|total sold|grand total|business summary)\b/.test(text)) {
      return result('SALES_SUMMARY', 0.9, 'sales-summary');
    }

    if (/\b(cash drawer|cash summary|cash collected|opening cash|closing cash|cash in|cash out|cash mismatch|cash difference)\b/.test(text)) {
      return result('CASH_SUMMARY', 0.9, 'cash-summary');
    }

    if (/\b(payment|payments|collection|collections|collected|qr|card|credit)\b/.test(text)) {
      return result('PAYMENT_SUMMARY', 0.88, 'payment-summary');
    }

    if (/\b(supplier|suppliers)\b.*\b(pay|paid|payable|due|remaining)\b/.test(text)) {
      return result('SUPPLIER_PAYABLES', 0.84, 'supplier-payables');
    }

    if (/\b(credit holder|credit holders|remaining credit|receivable|due customer|customer due)\b/.test(text)) {
      return result('CREDIT_HOLDERS', 0.84, 'credit-holders');
    }

    if (/\b(find|search|show|open|reprint)\b.*\b(bill|bills|invoice|invoices|receipt|receipts)\b/.test(text) || /\b(invoice code|bill number|invoice number|customer pan|pan bill)\b/.test(text)) {
      return result('BILL_SEARCH', 0.88, 'bill-search');
    }

    if (/\b(ird certified|ird certification|certified|fiscal|vat|pan|tax invoice)\b/.test(text)) {
      return result('IRD_COMPLIANCE_INFO', 0.82, 'ird-compliance-info');
    }

    if (/^(softzeno|pos)$/.test(text) || /\b(what is softzeno|tell me about softzeno|softzeno software|is softzeno good|what is pos|pos page)\b/.test(text)) {
      return result('DOMAIN_KNOWLEDGE', 0.86, 'software-info');
    }

    if (/\b(help|guide|assist|i am new|new using|confused|how to|what is|tell me about|explain|page|module|settings|menu|pos|dashboard|inventory|ledger|reports|operations|payments)\b/.test(text)) {
      return result('DOMAIN_KNOWLEDGE', 0.78, 'domain-knowledge');
    }

    return result('HELP', entities.corrected ? 0.62 : 0.55, entities.corrected ? 'fallback-after-fuzzy' : 'fallback-help');
  }
}