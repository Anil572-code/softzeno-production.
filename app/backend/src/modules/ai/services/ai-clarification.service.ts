import { Injectable } from '@nestjs/common';
import { AiClassifiedIntent } from './ai-intent-classifier.service';
import { AiConversationState } from './ai-conversation-state.service';
import { AiToolRegistryEntry } from './ai-tool-registry.service';

export type AiClarificationResult = {
  answer: string;
  reason: string;
  suggestions: string[];
};

@Injectable()
export class AiClarificationService {
  private originalNormalize(value: string) {
    return String(value || '')
      .toLowerCase()
      .replace(/[?.!,]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private isSingleTable(text: string, tableCode?: string) {
    if (!tableCode) return false;
    return /^[a-z]{1,3}[- ]?\d{1,3}$/i.test(text);
  }

  private isAreaOnly(text: string) {
    if (/\b(table|tables|free|billed|occupied|reserved|count|how many|show|list|tell me about)\b/.test(text)) return false;
    return /^(main hall|ground floor|first floor|second floor|roof top|garden area|outdoor area|indoor hall|vip lounge|main|ground|roof|garden)$/.test(text);
  }

  build(input: {
    message: string;
    classification: AiClassifiedIntent;
    state: AiConversationState;
    registryEntry?: AiToolRegistryEntry | null;
  }): AiClarificationResult | null {
    const original = this.originalNormalize(input.message);
    const text = input.classification.entities.normalizedText;
    const tableCode = input.classification.entities.tableCode || input.state.lastTableCode;

    if (/\b(have they paid|is it paid|is this paid|bill paid|paid the bill|payment status)\b/.test(text)) {
      if (tableCode) {
        return {
          reason: 'payment-follow-up-with-context',
          answer: [
            `Do you mean the payment status for ${tableCode}'s bill?`,
            '',
            `You can ask: "${tableCode} bill" to review the bill details. Full paid/unpaid follow-up will be connected with the payment-status tool in the next finance intelligence phase.`,
          ].join('\n'),
          suggestions: [`${tableCode} bill`, `Payment status of ${tableCode}`, 'Find old bill'],
        };
      }

      return {
        reason: 'payment-follow-up-no-context',
        answer: 'Which bill or table do you mean? Example: "T-11 bill" or "payment status of T-11".',
        suggestions: ['T-11 bill', 'Payment status of T-11', 'Find old bill'],
      };
    }

    if (/^(tabel|tabels|tablees|tbael|taable|tablle)$/.test(original)) {
      return {
        reason: 'table-typo',
        answer: 'Do you mean "table" or "tables"? I can show table status, free tables, billed tables, table bill, running orders, or seats/capacity.',
        suggestions: ['Show table status', 'How many free tables are there?', 'Show billed tables'],
      };
    }

    if (/^(seting|settng|setting)$/.test(original)) {
      return {
        reason: 'settings-typo',
        answer: 'Do you mean "settings"? I can explain business profile, users, roles, permissions, tax/PAN/VAT details, printers, outlets, and system preferences.',
        suggestions: ['What is Settings?', 'How do I update business profile?', 'How do permissions work?'],
      };
    }

    if (/^(pso|poss)$/.test(original)) {
      return {
        reason: 'pos-typo',
        answer: 'Do you mean "POS"? POS is where users take orders, send KOT/BOT, create bills, collect payments, and settle invoices.',
        suggestions: ['What is POS?', 'How do I take an order?', 'How do I send KOT/BOT?'],
      };
    }

    if (this.isSingleTable(text, input.classification.entities.tableCode)) {
      return {
        reason: 'single-table-code',
        answer: [
          `Do you want to check ${input.classification.entities.tableCode}?`,
          '',
          'Choose one:',
          '1. Table status',
          '2. Current bill',
          '3. Running orders',
          '4. Seats/capacity',
        ].join('\n'),
        suggestions: [
          `Status of ${input.classification.entities.tableCode}`,
          `${input.classification.entities.tableCode} bill`,
          `Orders of ${input.classification.entities.tableCode}`,
        ],
      };
    }

    if (/^(table|tables)$/.test(text)) {
      return {
        reason: 'table-ambiguous',
        answer: 'What do you want to check about tables? I can show total tables, free tables, billed tables, occupied tables, area-wise tables, or details for a specific table like T-5.',
        suggestions: ['How many tables are there?', 'Show billed tables', 'Is T-1 free?'],
      };
    }

    if (/^(billed|occupied|free|reserved)$/.test(text)) {
      return {
        reason: 'status-ambiguous',
        answer: `Do you mean ${text} tables? I can show the count or list related tables.`,
        suggestions: [`Show ${text} tables`, `How many tables are ${text}?`, 'Show table status'],
      };
    }

    if (input.classification.entities.areaName && this.isAreaOnly(text)) {
      const areaName = input.classification.entities.areaName;
      return {
        reason: 'area-ambiguous',
        answer: `Do you mean tables in ${areaName}? I can show total tables, free tables, billed tables, occupied tables, or seats/capacity in that area.`,
        suggestions: [`${areaName} tables`, `How many free tables in ${areaName}?`, `Show billed tables in ${areaName}`],
      };
    }

    if (/^(cash)$/.test(text)) {
      return {
        reason: 'cash-ambiguous',
        answer: 'Do you want cash summary, opening cash, closing cash, cash mismatch, or cash collection?',
        suggestions: ['Today cash summary', 'Opening cash today', 'Is there cash mismatch today?'],
      };
    }

    if (/^(stock)$/.test(text)) {
      return {
        reason: 'stock-ambiguous',
        answer: 'What stock information do you want? I can show low-stock items now, or you can ask about a specific item like "chicken stock".',
        suggestions: ['Show low stock items', 'Chicken stock', 'Show all available stock'],
      };
    }

    if (/^(momo|chicken|coke|drink|drinks|starter)$/.test(text)) {
      return {
        reason: 'item-ambiguous',
        answer: `Do you want ${text} stock, recipe/mapping, menu details, or sales performance?`,
        suggestions: [`${text} stock`, `${text} recipe`, `How many ${text} items are there?`],
      };
    }

    if (input.classification.intent === 'TABLE_BILL_LOOKUP' && !tableCode) {
      return {
        reason: 'missing-table-for-bill',
        answer: 'Which table bill do you want to check? Example: "T-1 bill" or "A-1 bill".',
        suggestions: ['T-1 bill', 'A-1 bill', 'Show billed tables'],
      };
    }

    if (input.classification.intent === 'ORDER_LOOKUP' && !tableCode && !/\b(pending|open|active|running)\b/.test(text)) {
      return {
        reason: 'missing-order-target',
        answer: 'Which table or order do you want to check? Example: "orders of A-1" or "running orders".',
        suggestions: ['Orders of A-1', 'Running orders', 'Pending orders'],
      };
    }

    if (input.classification.entities.corrected && input.classification.intent === 'HELP') {
      const corrected = input.classification.entities.normalizedText;
      return {
        reason: 'fuzzy-low-confidence',
        answer: `Do you mean "${corrected}"? I can help if you ask about tables, orders, bills, stock, cash, menu, reports, or settings.`,
        suggestions: ['Show table status', 'Show low stock items', 'What can you do?'],
      };
    }

    if (input.classification.intent === 'HELP' && input.classification.confidence < 0.65) {
      return {
        reason: 'low-confidence',
        answer: [
          'I am not fully sure what you mean.',
          'Do you want help with tables, orders, bills, stock, cash, menu, reports, or settings?',
        ].join('\n'),
        suggestions: ['Show table status', 'Find old bill', 'Show low stock items'],
      };
    }

    return null;
  }
}