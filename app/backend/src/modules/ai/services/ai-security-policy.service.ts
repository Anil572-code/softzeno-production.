import { Injectable } from '@nestjs/common';
import type { SoftzenoAiUser } from './ai-permission.service';
import type { AiResolvedEntities, AiRuntimeState } from './ai-runtime-types';

@Injectable()
export class AiSecurityPolicyService {
  normalize(message: unknown) {
    return String(message || '')
      .toLowerCase()
      .replace(/[?.!,]+/g, ' ')
      .replace(/[^a-z0-9\s'/-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  isExplanationOrHowTo(message: string) {
    const text = this.normalize(message);
    return /\b(what is|what are|meaning|define|explain|tell me about|teach me|learn|how to|how do i|how can i|what can we do|what can i do|guide me|steps|process|use|create|make|setup|set up|print)\b/.test(text);
  }

  isProductKnowledgeTopic(message: string) {
    const text = this.normalize(message);
    return /\b(softzeno|software|system|pos|point of sale|kot|bot|invoice|provisional bill|bill archive|final billing|billing|bill|ledger|account|business data|ird|fiscal|vat|pan|cash drawer|inventory|stock|menu|payment|payments|reports|settings|operations|role|admin|owner|staff|safe|security|secure|page|module)\b/.test(text);
  }

  isBusinessDataRequest(message: string, entities: AiResolvedEntities, state: AiRuntimeState) {
    const text = this.normalize(message);

    if (this.isExplanationOrHowTo(message) && this.isProductKnowledgeTopic(message)) return false;


    if (/\b(promote|promotion|suggest|recommend|tomorrow|improve sales|increase sales|grow sales|boost sales|sales going down|sale going down|why.*sales|why.*sale|reason.*sales|reason.*sale|business advice)\b/.test(text)) return true;
    if (/\b(send|show|list|all|every|total|count|number of|how many|summary|record|records)\b.*\b(bill|bills|invoice|invoices|receipt|receipts)\b/.test(text)) return true;
    if (/\b(bill|bills|invoice|invoices|receipt|receipts)\b.*\b(send|show|list|all|every|total|count|number of|how many|summary|record|records|till now|until now|overall|lifetime)\b/.test(text)) return true;
    if (entities.tableName) return true;
    if (/\b[a-z]{1,3}[-\s]?\d{1,3}\b/i.test(message)) return true;
    if (/\b(the bill|that bill|this bill|they paid|paid the bill|payment status|balance|due)\b/.test(text) && (state.lastBillTableName || state.lastTableName)) return true;

    if (/\b(top selling|best selling|most selling|most sold|most ordered|highest selling|fast moving|sold most|popular item|top item|items sold|item sales)\b/.test(text)) return true;
    if (/\b(today|yesterday|this week|last week|previous week|this month|this months|this month's|last month|previous month|current month|all time|date|from|to)\b.*\b(sale|sales|revenue|earning|income|collection|payment|cash|bill|invoice|stock|item|items|report)\b/.test(text)) return true;
    if (/\b(sale|sales|revenue|earning|income|collection|cash summary|cash drawer summary|payment summary|low stock|out of stock|stock summary|available stock|remaining stock)\b/.test(text)) return true;

    if (/\b(ledger|account|accounts)\b.*\b(remaining|due|payable|receivable|balance|active|count|how many|number of|payment|payments|total|summary)\b/.test(text)) return true;
    if (/\b(whose|who|which|list|show|check|how many|count|number of)\b.*\b(payment|payments|due|remaining|ledger|account|accounts|balance)\b/.test(text)) return true;

    if (/\b(billed|occupied|reserved|free|available)\b.*\b(table|tables)\b/.test(text)) return true;
    if (/\b(table|tables)\b.*\b(billed|occupied|reserved|free|available)\b/.test(text)) return true;
    if (/\b(which|what)\b.*\b(area|areas|floor|hall|section)\b.*\b(more|most|highest|largest|biggest|max|maximum)\b/.test(text)) return true;

    if (/\b(how much|what amount|amount|quantity|qty)\b.*\b(add|buy|purchase|refill|restock)\b/.test(text)) return true;
    if (/\b(add|buy|purchase|refill|restock)\b.*\b(how much|what amount|amount|quantity|qty)\b/.test(text)) return true;

    if (/\b(show|check|find|search|list|open|reprint|audit|how many|count|number of|total|summary|running|current|available|free|occupied|billed|reserved)\b.*\b(table|tables|bill|bills|invoice|invoices|receipt|receipts|order|orders|stock|inventory|cash|payment|sales|report|area|floor|hall|menu item|category)\b/.test(text)) return true;
    if (/\b(table|tables|bill|bills|invoice|invoices|order|orders|stock|cash|sales|area|floor|hall)\b.*\b(show|check|find|search|list|how many|count|number of|total|summary|running|current|available|free|occupied|billed|reserved|paid|due|balance)\b/.test(text)) return true;

    if (/^(stock|stocks|cash|tables|table|bills|bill|orders|order|ledger|ledgers|sales|payments|payment|momo|billed tables|occupied tables|reserved tables|free tables)$/.test(text)) return true;
    if (/^help me with (ledger|orders?)$/.test(text)) return true;

    return false;
  }

  containsSensitiveBusinessValue(message: string) {
    const text = this.normalize(message);
    if (/\b(pan|vat|taxpayer|customer phone|customer number|card number|password|token|api key|secret)\b/.test(text)) return true;
    if (/\b\d{5,}\/\d{2}-\d{3,}\b/.test(text)) return true;
    if (/\b\d{7,}\b/.test(text) && /\b(invoice|bill|pan|vat|phone|customer|payment)\b/.test(text)) return true;
    return false;
  }

  shouldUseProviderForConversation(message: string, user: SoftzenoAiUser, entities: AiResolvedEntities, state: AiRuntimeState) {
    const text = this.normalize(message);
    if (!text) return false;
    if (text.length > 900) return false;
    if (this.containsSensitiveBusinessValue(message)) return false;
    if (this.isBusinessDataRequest(message, entities, state)) return false;
    if (!user?.role) return false;
    return true;
  }

  providerContext(input: { user: SoftzenoAiUser; pageContext?: string; state: AiRuntimeState; entities: AiResolvedEntities }) {
    const role = String(input.user?.role || 'USER').toUpperCase();
    const page = String(input.pageContext || 'system').replace(/-/g, ' ');
    const pieces = [
      `Current role: ${role}`,
      `Current page: ${page}`,
      input.state.lastModule ? `Last module discussed: ${input.state.lastModule}` : null,
      input.state.lastConversationTopic ? `Last conversation topic: ${input.state.lastConversationTopic}` : null,
      input.state.teachingTopic ? `Teaching topic: ${input.state.teachingTopic}, step ${input.state.teachingStep || 1}` : null,
      input.entities.moduleName ? `Detected module: ${input.entities.moduleName}` : null,
    ].filter(Boolean);
    return pieces.join('\n');
  }
}
