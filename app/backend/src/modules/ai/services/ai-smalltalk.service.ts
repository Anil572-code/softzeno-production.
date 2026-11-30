import { Injectable } from '@nestjs/common';
import type { SoftzenoAiUser } from './ai-permission.service';
import type { AiRuntimePlan } from './ai-runtime-types';

@Injectable()
export class AiSmalltalkService {
  private normalize(message: string) {
    return String(message || '')
      .toLowerCase()
      .replace(/[?.!,]+/g, ' ')
      .replace(/[^a-z0-9\s'-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private role(user: SoftzenoAiUser) {
    return String(user.role || 'USER').toUpperCase();
  }

  private page(pageContext?: string) {
    return String(pageContext || 'system').replace(/-/g, ' ');
  }

  private hasOperationalIntent(text: string) {
    return /\b(sale|sales|revenue|earning|income|bill|bills|invoice|invoices|order|orders|takeaway|take-away|kot|bot|table|tables|stock|inventory|cash|payment|payments|ledger|account|accounts|credit|due|balance|report|reports|menu|pos|final billing|provisional bill)\b/.test(text);
  }

  tryAnswer(message: string, user: SoftzenoAiUser, pageContext?: string): AiRuntimePlan | null {
    const text = this.normalize(message);
    const role = this.role(user);
    const page = this.page(pageContext);
    if (!text) return null;

    const hasGreeting = /\b(hi|hii|hello|helo|helloo|hey|hlo|hlw|namaste|namaskar|good morning|good afternoon|good evening)\b/.test(text);
    const asksWellbeing = /\b(how are you|how r you|how you doing|how are things|how is it going|are you doing well|are you fine|are you well|are you ok|are you okay|doing well)\b/.test(text);
    const casualPing = /\b(whats up|what's up|sup|yo|you there|are you there)\b/.test(text);
    const operationalIntent = this.hasOperationalIntent(text);

    if (!operationalIntent && ((hasGreeting && asksWellbeing) || asksWellbeing || casualPing)) {
      return this.answer([
        'I am working well and ready to help with Softzeno.',
        '',
        'You can ask me to explain a page, guide a workflow, or check permitted business information through backend tools.',
        '',
        `Current page: ${page}`,
        `Current role: ${role}.`,
      ], 'wellbeing');
    }

    if (!operationalIntent && hasGreeting) {
      return this.answer([
        'Hello. I am Softzeno AI Agent.',
        '',
        `Current page: ${page}`,
        `Your role: ${role}`,
        '',
        'I can explain Softzeno, guide workflows, or read permitted business data through backend tools.',
      ], 'greeting');
    }

    if (!operationalIntent && /\b(what are you doing|what do you do|what can you do|how will you assist me|how can you help|what can you help me with|can you help me|help me|assist me|guide me)\b/.test(text)) {
      return this.answer([
        'I help you use Softzeno safely.',
        '',
        'I can:',
        '1. Explain Softzeno pages and workflows.',
        '2. Guide tasks like KOT/BOT, provisional bill, final billing, bill archive, ledger setup, and cash drawer flow.',
        '3. Read permitted live business information through backend tools when your role allows it.',
        '4. Keep protected actions safe by guiding you to the correct screen instead of changing records from chat.',
        '',
        `Your role is ${role}.`,
      ], 'capability');
    }

    if (/\b(who are you|what are you|your name|softzeno ai|ai agent)\b/.test(text)) {
      return this.answer([
        'I am Softzeno AI Agent.',
        '',
        'I am built into Softzeno to help with POS/RMS/HMS workflows, product guidance, and safe read-only business insights.',
      ], 'identity');
    }

    if (/\b(where are you from|where do you live|are you human|who made you)\b/.test(text)) {
      return this.answer([
        'I am built into the Softzeno software workspace.',
        '',
        'I am not a human staff member. I help from inside the system with safe guidance and permitted backend data checks.',
      ], 'origin');
    }

    if (/^(thanks|thank you|thankyou|ok thanks|okay thanks)$/i.test(text)) {
      return this.answer(['You are welcome. What would you like to do next in Softzeno?'], 'thanks');
    }

    return null;
  }

  private answer(lines: string[], reason: string): AiRuntimePlan {
    return {
      action: 'DIRECT_ANSWER',
      tool: 'none',
      mode: 'GENERAL',
      reason,
      confidence: 0.95,
      answer: lines.join('\n'),
      statePatch: { pendingClarification: null, lastConversationTopic: reason },
    };
  }
}