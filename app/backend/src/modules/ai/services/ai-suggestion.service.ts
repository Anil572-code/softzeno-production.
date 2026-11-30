import { Injectable } from '@nestjs/common';
import { AiClassifiedIntent } from './ai-intent-classifier.service';
import { AiConversationState } from './ai-conversation-state.service';

@Injectable()
export class AiSuggestionService {
  suggestFor(classification: AiClassifiedIntent, state?: AiConversationState) {
    const table = classification.entities.tableCode || state?.lastTableCode;

    if (table) {
      return [`${table} bill`, `Orders of ${table}`, `Status of ${table}`];
    }

    switch (classification.intent) {
      case 'GREETING':
      case 'AGENT_CAPABILITIES':
      case 'IDENTITY':
        return ['Show table status', 'Find old bill', 'Show low stock items'];
      case 'FLOOR_AREA_SUMMARY':
        return ['How many areas are there?', 'Main Hall tables', 'Show billed tables'];
      case 'MENU_SUMMARY':
      case 'MENU_CATEGORY_SUMMARY':
        return ['How many menu items are there?', 'How many starter items are there?', 'Show unavailable menu items'];
      case 'CASH_SUMMARY':
      case 'PAYMENT_SUMMARY':
        return ['Today cash summary', 'Opening cash today', 'Is there cash mismatch today?'];
      case 'INVENTORY_ITEM_LOOKUP':
        return ['Show low stock items', 'Chicken stock', 'Show all available stock'];
      case 'RECIPE_LOOKUP':
        return ['Momo recipe', 'Chicken recipe', 'Recipe mapping'];
      default:
        return ['Show table status', 'Find old bill', 'How do I send KOT/BOT?'];
    }
  }
}