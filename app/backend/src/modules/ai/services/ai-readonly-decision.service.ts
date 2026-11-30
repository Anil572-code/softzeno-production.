import { Injectable } from '@nestjs/common';
import { AiClassifiedIntent } from './ai-intent-classifier.service';

@Injectable()
export class AiReadonlyDecisionService {
  guidanceFor(message: string, classification: AiClassifiedIntent) {
    const text = String(message || '').toLowerCase();

    if (classification.intent === 'SAFE_ACTION_GUIDANCE') {
      return [
        'I can guide you, but I cannot perform protected actions directly from chat.',
        '',
        'Use the approved Softzeno screen and authorized role for actions like void, refund, settlement, cash drawer, stock adjustment, or invoice correction.',
        'Always enter a clear reason so the backend audit log stays complete.',
      ].join('\n');
    }

    if (/\b(are you read only|read only|can you change data|can you edit data)\b/.test(text)) {
      return [
        'For protected business records, I work in read-and-guide mode.',
        'I can inspect permitted data, explain issues, suggest next steps, and guide authorized users.',
        'I do not directly change invoices, VAT/IRD records, cash drawer, stock, users, roles, or permissions from chat.',
      ].join('\n');
    }

    return null;
  }
}