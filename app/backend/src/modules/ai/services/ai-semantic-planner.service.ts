import { Injectable, Logger } from '@nestjs/common';
import { SoftzenoAiUser } from './ai-permission.service';
import { AiClassifiedIntent, AiIntentClassifierService, AiIntentKey } from './ai-intent-classifier.service';
import { AiConversationStateService, AiConversationState } from './ai-conversation-state.service';
import { AiFuzzyNormalizerService } from './ai-fuzzy-normalizer.service';
import { isExternalAiProviderEnabled } from '../../../config/environment';

type PlannerAction = 'RUN_TOOL' | 'ASK_CLARIFICATION' | 'DIRECT_ANSWER' | 'PASS';

export type AiSemanticPlan = {
  action: PlannerAction;
  intent: AiIntentKey;
  confidence: number;
  tool?: string | null;
  toolMessage?: string;
  entities?: Record<string, unknown>;
  answer?: string;
  clarificationQuestion?: string;
  options?: string[];
  reason?: string;
  source: 'local' | 'provider' | 'fallback';
  classification: AiClassifiedIntent;
};

type RawProviderPlan = {
  action?: string;
  intent?: string;
  tool?: string | null;
  confidence?: number;
  entities?: Record<string, unknown>;
  rewrittenMessage?: string;
  toolMessage?: string;
  answer?: string;
  clarificationQuestion?: string;
  options?: string[];
  reason?: string;
};

const VALID_INTENTS: AiIntentKey[] = [
  'GREETING',
  'IDENTITY',
  'AGENT_CAPABILITIES',
  'READ_ONLY_INFO',
  'PASSWORD_SECURITY',
  'CURRENT_ROLE',
  'CURRENT_DATE_TIME',
  'DOMAIN_KNOWLEDGE',
  'SALES_SUMMARY',
  'TOP_SELLING_ITEMS',
  'PAYMENT_SUMMARY',
  'CASH_SUMMARY',
  'TABLE_STATUS',
  'TABLE_DETAIL',
  'TABLE_BILL_LOOKUP',
  'FLOOR_AREA_SUMMARY',
  'ORDER_LOOKUP',
  'PENDING_ORDERS',
  'MENU_SUMMARY',
  'MENU_CATEGORY_SUMMARY',
  'INVENTORY_ITEM_LOOKUP',
  'RECIPE_LOOKUP',
  'SUPPLIER_PAYABLES',
  'CREDIT_HOLDERS',
  'BILL_SEARCH',
  'BILL_AUDIT',
  'SAFE_ACTION_GUIDANCE',
  'BEST_SALES_DAY',
  'IRD_COMPLIANCE_INFO',
  'HELP',
  'CLARIFICATION',
];

const TOOL_BY_INTENT: Partial<Record<AiIntentKey, string>> = {
  SALES_SUMMARY: 'sales_summary',
  TOP_SELLING_ITEMS: 'top_selling_items',
  PAYMENT_SUMMARY: 'cash_summary',
  CASH_SUMMARY: 'cash_summary',
  TABLE_STATUS: 'table_status',
  TABLE_DETAIL: 'table_detail',
  TABLE_BILL_LOOKUP: 'table_bill_lookup',
  FLOOR_AREA_SUMMARY: 'floor_area_summary',
  ORDER_LOOKUP: 'order_lookup',
  PENDING_ORDERS: 'order_lookup',
  MENU_SUMMARY: 'menu_summary',
  MENU_CATEGORY_SUMMARY: 'menu_category_summary',
  BILL_SEARCH: 'bill_search',
  BILL_AUDIT: 'bill_search',
};

const TOOL_INTENTS = new Set<AiIntentKey>(Object.keys(TOOL_BY_INTENT) as AiIntentKey[]);

@Injectable()
export class AiSemanticPlannerService {
  private readonly logger = new Logger(AiSemanticPlannerService.name);

  constructor(
    private readonly classifier: AiIntentClassifierService,
    private readonly state: AiConversationStateService,
    private readonly fuzzy: AiFuzzyNormalizerService,
  ) {}

  private get provider() {
    return String(process.env.SOFTZENO_AI_PROVIDER || 'nvidia').toLowerCase();
  }

  private get apiKey() {
    if (this.provider === 'nvidia') return process.env.NVIDIA_API_KEY || '';
    if (this.provider === 'openrouter') return process.env.OPENROUTER_API_KEY || '';
    return process.env.OPENAI_API_KEY || '';
  }

  private get baseUrl() {
    const configured = String(process.env.SOFTZENO_AI_BASE_URL || '').trim().replace(/\/$/, '');
    if (configured) return configured;
    if (this.provider === 'nvidia') return 'https://integrate.api.nvidia.com/v1';
    if (this.provider === 'openrouter') return 'https://openrouter.ai/api/v1';
    return 'https://api.openai.com/v1';
  }

  private get model() {
    if (process.env.SOFTZENO_AI_MODEL) return process.env.SOFTZENO_AI_MODEL;
    if (this.provider === 'nvidia') return 'nvidia/nemotron-3-ultra-550b-a55b';
    return 'gpt-4.1-mini';
  }

  private isProviderEnabled() {
    const enabled = String(process.env.SOFTZENO_AI_ENABLE_SEMANTIC_PLANNER_PROVIDER || 'false')
      .trim()
      .toLowerCase();
    return (
      isExternalAiProviderEnabled() &&
      enabled === 'true' &&
      this.provider !== 'off' &&
      Boolean(this.apiKey)
    );
  }

  private buildClassification(message: string, intent: AiIntentKey, confidence: number, reason: string): AiClassifiedIntent {
    const base = this.classifier.classify(message);
    return { ...base, intent, confidence, reason };
  }

  private normalize(message: unknown) {
    return this.fuzzy.normalize(message).normalizedText;
  }

  private extractTable(text: string) {
    const match = /\b([a-z]{1,3})[- ]?(\d{1,3})\b/i.exec(text);
    return match ? `${match[1].toUpperCase()}-${match[2]}` : undefined;
  }

  private extractArea(text: string) {
    const match = /\b(main hall|ground floor|first floor|second floor|vip lounge|roof top|garden area|outdoor area|indoor hall)\b/i.exec(text);
    if (!match) return undefined;
    return match[1]
      .split(' ')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ');
  }

  private toolForIntent(intent: AiIntentKey) {
    return TOOL_BY_INTENT[intent] || null;
  }

  private planTool(input: {
    message: string;
    normalized: string;
    intent: AiIntentKey;
    confidence: number;
    reason: string;
    state: AiConversationState;
    entities?: Record<string, unknown>;
  }): AiSemanticPlan {
    const tableName = String(input.entities?.tableName || this.extractTable(input.normalized) || input.state.lastTableCode || '').trim();
    const areaName = String(input.entities?.areaName || this.extractArea(input.normalized) || input.state.lastAreaName || '').trim();
    const rewrittenParts = [input.message];

    if (tableName && !input.message.toLowerCase().includes(tableName.toLowerCase())) rewrittenParts.push(`table ${tableName}`);
    if (areaName && !input.message.toLowerCase().includes(areaName.toLowerCase())) rewrittenParts.push(`area ${areaName}`);

    if (input.intent === 'TABLE_BILL_LOOKUP' && tableName) rewrittenParts.push(`${tableName} bill`);
    if (input.intent === 'TABLE_DETAIL' && tableName) rewrittenParts.push(`${tableName} table status seats`);
    if (input.intent === 'FLOOR_AREA_SUMMARY' && areaName) rewrittenParts.push(`${areaName} tables`);

    return {
      action: 'RUN_TOOL',
      intent: input.intent,
      confidence: input.confidence,
      tool: this.toolForIntent(input.intent),
      toolMessage: rewrittenParts.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
      entities: {
        ...input.entities,
        tableName: tableName || undefined,
        areaName: areaName || undefined,
      },
      reason: input.reason,
      source: 'local',
      classification: this.buildClassification(input.message, input.intent, input.confidence, input.reason),
    };
  }

  private directAnswer(input: {
    message: string;
    normalized: string;
    user: SoftzenoAiUser;
    pageContext?: string;
  }): AiSemanticPlan | null {
    const text = input.normalized;
    const role = String(input.user.role || 'USER').toUpperCase();

    const direct = (intent: AiIntentKey, answer: string, confidence = 0.94, reason = 'local-direct'): AiSemanticPlan => ({
      action: 'DIRECT_ANSWER',
      intent,
      confidence,
      answer,
      reason,
      source: 'local',
      classification: this.buildClassification(input.message, intent, confidence, reason),
    });

    if (/^(hi|hello|hey|namaste|namaskar|how are you|are you fine|are you ok|are you okay|are you doing well|greetings)$/.test(text)) {
      return direct(
        'GREETING',
        [
          'Hello. I am ready to help with Softzeno.',
          '',
          `Current page: ${input.pageContext || 'workspace'}`,
          `Your role: ${role}`,
          '',
          'Ask me about tables, bills, orders, stock, cash, menu, reports, settings, or how to use this page.',
        ].join('\n'),
        0.97,
        'greeting',
      );
    }

    if (/\b(where are you from|where do you come from|who built you|who made you)\b/.test(text)) {
      return direct(
        'IDENTITY',
        [
          'I am Softzeno AI Agent, built for Softzeno users inside this POS/RMS/HMS system.',
          '',
          'I do not have a physical location like a person. My job is to assist you inside Softzeno with tables, bills, orders, stock, cash, reports, settings, and safe workflow guidance.',
        ].join('\n'),
        0.95,
        'agent-origin',
      );
    }
    if (/\b(who are you|what are you|softzeno ai|ai agent|agent)\b/.test(text)) {
      return direct(
        'IDENTITY',
        [`I am Softzeno AI Agent.`, '', 'I help with POS/RMS/HMS conversations, permitted live business answers, and safe workflow guidance.', '', `Your current role is ${role}.`].join('\n'),
        0.96,
        'identity',
      );
    }

    if (/\b(what can you do|how can you help|can you help|help me|guide me|assist me|how will you assist|how do you assist|capabilities|what do you do)\b/.test(text)) {
      return direct(
        'AGENT_CAPABILITIES',
        [
          'I can assist you in read-only conversation mode.',
          '',
          '1. Explain Softzeno screens and workflows such as POS, KOT/BOT, menu, inventory, payments, reports, settings, and operations.',
          '2. Read permitted live business data such as table status, running orders, table bills, low stock, cash summary, and sales reports.',
          '3. Ask smart clarification when your message is short or misspelled.',
          '4. Guide authorized users through protected actions safely without directly changing records.',
          '',
          'I do not directly void bills, change VAT/IRD records, edit stock, open cash drawer, or change roles from chat.',
        ].join('\n'),
        0.96,
        'capabilities',
      );
    }

    if (/\b(read only|are you read only|can you change|can you edit|can you modify|can you delete)\b/.test(text)) {
      return direct(
        'READ_ONLY_INFO',
        'Yes. In protected business workflows, I work as a read-and-guide agent. I can check permitted information, explain what to do, and suggest next steps, but I do not directly change invoices, VAT/IRD records, cash drawer, stock, users, roles, or permissions from chat.',
        0.96,
        'read-only',
      );
    }

    if (/\b(is this software safe|software safe|softzeno safe|is softzeno safe)\b/.test(text)) {
      return direct(
        'READ_ONLY_INFO',
        [
          'Softzeno can be safe when permissions, audit logs, and protected workflows are used properly.',
          '',
          'The AI Agent stays read-only for protected actions. It can guide users, check permitted data, and explain risks, but sensitive actions must be completed from the proper Softzeno screen by an authorized user.',
        ].join('\n'),
        0.94,
        'software-safety',
      );
    }

    if (/\b(what is softzeno|tell me about softzeno|softzeno software|is softzeno good|^softzeno$)\b/.test(text)) {
      return direct(
        'DOMAIN_KNOWLEDGE',
        [
          'Softzeno is a POS/RMS/HMS platform for restaurant and hospitality operations.',
          '',
          'It helps manage table orders, KOT/BOT, billing, bill archive, payments, cash drawer, menu, inventory, reports, ledger, operations, settings, and fiscal/IRD-safe records.',
          '',
          'The goal is a reliable, easy-to-use system for staff and owners, with permission control and audit-safe business workflows.',
        ].join('\n'),
        0.93,
        'softzeno-overview',
      );
    }

    if (/\b(password|my password|show password|forgot password)\b/.test(text)) {
      return direct('PASSWORD_SECURITY', 'I cannot see or reveal passwords. Use the approved password reset or account recovery flow from Softzeno login/admin settings.', 0.98, 'password-security');
    }

    if (/\b(what is my role|my role|which role am i|who am i logged in as)\b/.test(text)) {
      return direct('CURRENT_ROLE', `Your current Softzeno role is ${role}.`, 0.98, 'current-role');
    }

    if (/\b(what is today date|today date|current date|what day is today|what time|time now|current time)\b/.test(text)) {
      const now = new Date();
      const nepalNow = new Date(now.getTime() + (5 * 60 + 45) * 60 * 1000);
      const value = new Intl.DateTimeFormat('en-GB', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
      }).format(nepalNow);
      return direct('CURRENT_DATE_TIME', `Current Nepal date/time: ${value}.`, 0.96, 'date-time');
    }

    if (/\b(how|how to|guide|explain|steps|process)\b.*\b(void|delete|refund|settle|open cash drawer|close cash drawer)\b/.test(text)) {
      return direct(
        'SAFE_ACTION_GUIDANCE',
        [
          'I can guide you, but I will not perform the protected action from chat.',
          '',
          'Use the correct Softzeno screen, select the bill/order/item, choose the approved action, enter a reason when required, and confirm with an authorized role. The backend should log the action for audit safety.',
        ].join('\n'),
        0.93,
        'safe-action-guidance',
      );
    }

    return null;
  }

  private localPlan(input: {
    message: string;
    normalized: string;
    user: SoftzenoAiUser;
    pageContext?: string;
    state: AiConversationState;
  }): AiSemanticPlan {
    const text = input.normalized;
    const tableName = this.extractTable(text) || input.state.lastTableCode;
    const areaName = this.extractArea(text) || input.state.lastAreaName;
    const yesNo = /^(yes|yeah|yep|ok|okay|sure|fine)$/i.test(text);

    const direct = this.directAnswer(input);
    if (direct) return direct;

    if (yesNo && input.state.lastTableCode) {
      return {
        action: 'ASK_CLARIFICATION',
        intent: 'CLARIFICATION',
        confidence: 0.92,
        clarificationQuestion: `Please choose what you want for ${input.state.lastTableCode}: status, bill, running orders, or seats/capacity.`,
        options: ['Status', 'Current bill', 'Running orders', 'Seats/capacity'],
        reason: 'yes-after-table-clarification',
        source: 'local',
        classification: this.buildClassification(input.message, 'CLARIFICATION', 0.92, 'yes-after-table-clarification'),
      };
    }

    if (yesNo && input.state.lastAreaName) {
      return {
        action: 'ASK_CLARIFICATION',
        intent: 'CLARIFICATION',
        confidence: 0.9,
        clarificationQuestion: `Please choose what you want for ${input.state.lastAreaName}: table summary, free tables, billed tables, occupied tables, or total seats.`,
        options: ['Table summary', 'Free tables', 'Billed tables', 'Occupied tables', 'Total seats'],
        reason: 'yes-after-area-clarification',
        source: 'local',
        classification: this.buildClassification(input.message, 'CLARIFICATION', 0.9, 'yes-after-area-clarification'),
      };
    }

    if (/^(pos|menu|settings)$/.test(text)) {
      const answer = text === 'pos'
        ? 'Do you mean POS? POS is where users take orders, send KOT/BOT, create bills, collect payments, and settle invoices.'
        : text === 'menu'
          ? 'Do you mean menu? Menu is where you manage sellable items, categories, prices, availability, and KOT/BOT routes.'
          : 'Do you mean settings? Settings is where authorized users configure business profile, users, roles, permissions, printers, tax/PAN/VAT details, and system preferences.';

      return {
        action: 'DIRECT_ANSWER',
        intent: 'DOMAIN_KNOWLEDGE',
        confidence: 0.88,
        answer,
        reason: 'single-module-word',
        source: 'local',
        classification: this.buildClassification(input.message, 'DOMAIN_KNOWLEDGE', 0.88, 'single-module-word'),
      };
    }

    if (/^(table|tables)$/.test(text)) {
      return {
        action: 'ASK_CLARIFICATION',
        intent: 'CLARIFICATION',
        confidence: 0.9,
        clarificationQuestion: 'What do you want to check about tables?',
        options: ['Total table status', 'Free tables', 'Billed tables', 'Occupied tables', 'Area-wise tables', 'Specific table like T-5'],
        reason: 'table-ambiguous',
        source: 'local',
        classification: this.buildClassification(input.message, 'CLARIFICATION', 0.9, 'table-ambiguous'),
      };
    }

    if (/^(stock|stocks|inventory)$/.test(text)) {
      return {
        action: 'ASK_CLARIFICATION',
        intent: 'CLARIFICATION',
        confidence: 0.9,
        clarificationQuestion: 'What stock information do you want?',
        options: ['Low stock items', 'All available stock', 'Specific item stock like chicken', 'Stock movement'],
        reason: 'stock-ambiguous',
        source: 'local',
        classification: this.buildClassification(input.message, 'CLARIFICATION', 0.9, 'stock-ambiguous'),
      };
    }

    if (/^(cash)$/.test(text)) {
      return {
        action: 'ASK_CLARIFICATION',
        intent: 'CLARIFICATION',
        confidence: 0.9,
        clarificationQuestion: 'What cash information do you want?',
        options: ['Today cash summary', 'Opening cash', 'Closing cash', 'Cash mismatch', 'Cash collection'],
        reason: 'cash-ambiguous',
        source: 'local',
        classification: this.buildClassification(input.message, 'CLARIFICATION', 0.9, 'cash-ambiguous'),
      };
    }

    if (tableName && /^([a-z]{1,3})[- ]?(\d{1,3})$/i.test(text)) {
      return {
        action: 'ASK_CLARIFICATION',
        intent: 'CLARIFICATION',
        confidence: 0.92,
        clarificationQuestion: `Do you want to check ${tableName}?`,
        options: ['Table status', 'Current bill', 'Running orders', 'Seats/capacity'],
        reason: 'bare-table',
        source: 'local',
        classification: this.buildClassification(input.message, 'CLARIFICATION', 0.92, 'bare-table'),
      };
    }

    if (tableName && /\b(bill|amount|total|paid|payment status|have they paid|paid the bill)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'TABLE_BILL_LOOKUP', confidence: 0.94, reason: 'table-bill', state: input.state, entities: { tableName } });
    }

    if (tableName && /\b(order|orders|running|pending|active)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'ORDER_LOOKUP', confidence: 0.93, reason: 'table-orders', state: input.state, entities: { tableName } });
    }

    if (tableName && /\b(free|available|status|table|seat|seats|capacity)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'TABLE_DETAIL', confidence: 0.92, reason: 'table-detail', state: input.state, entities: { tableName } });
    }

    if (areaName && /\b(table|tables|free|billed|occupied|reserved|seat|seats|capacity|area|hall|floor|about|tell)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'FLOOR_AREA_SUMMARY', confidence: 0.93, reason: 'area-summary', state: input.state, entities: { areaName } });
    }

    if (/\b(how many|count|total)\b.*\b(area|areas|floor|floors|hall|halls)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'FLOOR_AREA_SUMMARY', confidence: 0.92, reason: 'area-count', state: input.state });
    }

    if (/\b(how many|count|total|show|list)\b.*\b(menu|item|items|category|categories|starter|starters|department|departments)\b/.test(text)) {
      const intent: AiIntentKey = /\b(category|categories|starter|starters)\b/.test(text) ? 'MENU_CATEGORY_SUMMARY' : 'MENU_SUMMARY';
      return this.planTool({ message: input.message, normalized: text, intent, confidence: 0.92, reason: 'menu-count', state: input.state });
    }

    if (/\b(show|list|available|all)\b.*\b(stock|stocks|inventory)\b/.test(text) || /\b\w+\s+stock(s)?\b/.test(text)) {
      return {
        action: 'DIRECT_ANSWER',
        intent: 'INVENTORY_ITEM_LOOKUP',
        confidence: 0.8,
        answer: 'I understood this as an inventory stock request. The next backend tool should connect this to available stock and item-level stock lookup. For now, I can show low-stock items if you ask "show low stock items".',
        reason: 'inventory-tool-not-connected',
        source: 'local',
        classification: this.buildClassification(input.message, 'INVENTORY_ITEM_LOOKUP', 0.8, 'inventory-tool-not-connected'),
      };
    }

    if (/\b(top selling|best selling|most selling|best item|top item)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'TOP_SELLING_ITEMS', confidence: 0.9, reason: 'top-selling', state: input.state });
    }

    if (/\b(sale|sales|revenue|earning|income)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'SALES_SUMMARY', confidence: 0.9, reason: 'sales-summary', state: input.state });
    }

    if (/\b(low stock|stock low|out of stock|refill|restock)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'INVENTORY_ITEM_LOOKUP', confidence: 0.84, reason: 'stock-intent', state: input.state });
    }

    if (/\b(payment|collection|cash summary|opening cash|closing cash|cash mismatch|cash collected)\b/.test(text)) {
      return this.planTool({ message: input.message, normalized: text, intent: 'CASH_SUMMARY', confidence: 0.9, reason: 'cash-summary', state: input.state });
    }

    const classified = this.classifier.classify(text);
    if (TOOL_INTENTS.has(classified.intent)) {
      return this.planTool({ message: input.message, normalized: text, intent: classified.intent, confidence: classified.confidence, reason: classified.reason, state: input.state });
    }

    if (/\b(help|support|assist|guide|what should i do|where should i go)\b/.test(text)) {
      return {
        action: 'DIRECT_ANSWER',
        intent: 'AGENT_CAPABILITIES',
        confidence: 0.84,
        answer: [
          'Yes, I can help you with Softzeno.',
          '',
          'Tell me the task, or ask naturally like:',
          '- check A-1 bill',
          '- show free tables',
          '- show low stock items',
          '- find old bill',
          '- how do I send KOT/BOT?',
        ].join('\n'),
        reason: 'local-help-fallback',
        source: 'local',
        classification: this.buildClassification(input.message, 'AGENT_CAPABILITIES', 0.84, 'local-help-fallback'),
      };
    }

    return {
      action: 'PASS',
      intent: classified.intent,
      confidence: classified.confidence,
      reason: classified.reason,
      source: 'fallback',
      classification: classified,
    };
  }

  private extractJson(text: string): RawProviderPlan | null {
    const clean = String(text || '').trim().replace(/```json/gi, '').replace(/```/g, '').trim();
    const start = clean.indexOf('{');
    const end = clean.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(clean.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  private normalizeProviderPlan(message: string, raw: RawProviderPlan, state: AiConversationState): AiSemanticPlan | null {
    const intent = String(raw.intent || '').toUpperCase() as AiIntentKey;
    if (!VALID_INTENTS.includes(intent)) return null;

    const actionText = String(raw.action || '').toUpperCase();
    const action: PlannerAction =
      actionText === 'RUN_TOOL' || actionText === 'ASK_CLARIFICATION' || actionText === 'DIRECT_ANSWER' || actionText === 'PASS'
        ? (actionText as PlannerAction)
        : TOOL_INTENTS.has(intent)
          ? 'RUN_TOOL'
          : intent === 'CLARIFICATION'
            ? 'ASK_CLARIFICATION'
            : 'DIRECT_ANSWER';

    const confidence = Math.max(0, Math.min(1, Number(raw.confidence ?? 0.75)));
    const classification = this.buildClassification(message, intent, confidence, raw.reason || 'provider-semantic-plan');
    const entities = raw.entities || {};
    const toolMessage = String(raw.toolMessage || raw.rewrittenMessage || '').trim() || this.planTool({ message, normalized: this.normalize(message), intent, confidence, reason: 'provider-tool-message', state, entities }).toolMessage;

    return {
      action,
      intent,
      confidence,
      tool: raw.tool || this.toolForIntent(intent),
      entities,
      answer: raw.answer,
      clarificationQuestion: raw.clarificationQuestion,
      options: Array.isArray(raw.options) ? raw.options.map(String).slice(0, 6) : undefined,
      reason: raw.reason || 'provider-semantic-plan',
      toolMessage,
      source: 'provider',
      classification,
    };
  }

  private buildPrompt(input: {
    message: string;
    normalized: string;
    user: SoftzenoAiUser;
    pageContext?: string;
    state: AiConversationState;
  }) {
    return [
      'You are the semantic conversation planner for Softzeno AI Agent.',
      'Return STRICT JSON only. No markdown, no prose outside JSON.',
      'Do not answer business data directly. Softzeno backend will fetch real data locally.',
      '',
      'Allowed actions: RUN_TOOL, ASK_CLARIFICATION, DIRECT_ANSWER, PASS.',
      'Use RUN_TOOL for read-only backend data.',
      'Use ASK_CLARIFICATION for short or ambiguous messages.',
      'Use DIRECT_ANSWER only for identity, capabilities, product overview, safety, read-only mode, password safety, and general conversation.',
      '',
      'Tools:',
      '- table_status: table counts and free/occupied/billed/reserved status',
      '- table_detail: one table details such as area, seats, active order',
      '- table_bill_lookup: current/running/final bill for a specific table',
      '- order_lookup: running or pending orders',
      '- floor_area_summary: floor/area/hall tables and seats',
      '- menu_summary: menu item/category/department counts',
      '- menu_category_summary: category-specific menu counts',
      '- sales_summary: sales/revenue by date/range',
      '- top_selling_items: top/best selling items by date/range',
      '- cash_summary: cash/payment/collection/opening/closing/mismatch summary',
      '- bill_search: find old bills/invoices/receipts',
      '',
      'Important examples:',
      '- "A-1 table" -> RUN_TOOL table_detail, tableName A-1',
      '- "A-1 bill" -> RUN_TOOL table_bill_lookup, tableName A-1',
      '- "T-5" -> ASK_CLARIFICATION with status/bill/orders/seats',
      '- "mneu" or "poos" -> DIRECT_ANSWER explaining menu or POS',
      '- "have they paid the bill" -> use last table/bill context and choose table_bill_lookup or ask clarification',
      '- "is this software safe" -> DIRECT_ANSWER about read-only safety, roles, audit logs',
      '',
      'Return JSON shape:',
      '{"action":"RUN_TOOL|ASK_CLARIFICATION|DIRECT_ANSWER|PASS","intent":"INTENT_NAME","tool":"tool_name_or_null","confidence":0.0,"entities":{"tableName":"T-5","areaName":"Main Hall","itemName":"Chicken","categoryName":"Starter"},"rewrittenMessage":"clear message for backend tool","clarificationQuestion":"question if needed","options":["option1"],"answer":"short direct answer only if DIRECT_ANSWER","reason":"short reason"}',
      '',
      `User role: ${input.user.role || 'USER'}`,
      `Current page: ${input.pageContext || 'unknown'}`,
      `Conversation state: ${JSON.stringify(input.state || {})}`,
      `Normalized message: ${input.normalized}`,
      `Original message: ${input.message}`,
    ].join('\n');
  }

  private async providerPlan(input: {
    message: string;
    normalized: string;
    user: SoftzenoAiUser;
    pageContext?: string;
    state: AiConversationState;
  }): Promise<AiSemanticPlan | null> {
    if (!this.isProviderEnabled()) return null;

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: this.model,
          messages: [
            { role: 'system', content: this.buildPrompt(input) },
            { role: 'user', content: input.message },
          ],
          temperature: 0,
          max_tokens: 420,
          stream: false,
        }),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => '');
        this.logger.warn(`semantic planner provider failed: ${response.status} ${body.slice(0, 200)}`);
        return null;
      }

      const data = await response.json();
      const text = data?.choices?.[0]?.message?.content || data?.output_text || '';
      const raw = this.extractJson(text);
      if (!raw) return null;
      return this.normalizeProviderPlan(input.message, raw, input.state);
    } catch (error) {
      this.logger.warn(`semantic planner error: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }

  async plan(input: {
    message: string;
    user: SoftzenoAiUser;
    businessId: string;
    conversationId?: string | null;
    pageContext?: string;
  }): Promise<AiSemanticPlan> {
    const state = await this.state.getState({
      businessId: input.businessId,
      conversationId: input.conversationId,
      currentMessage: input.message,
    });

    const normalized = this.normalize(input.message);
    const local = this.localPlan({
      message: input.message,
      normalized,
      user: input.user,
      pageContext: input.pageContext,
      state,
    });

    // Local rules handle high-confidence safety, short messages, and core POS entities.
    // Provider planner is used only when local pass/low confidence needs semantic help.
    if (local.action !== 'PASS' && local.confidence >= 0.78) {
      return local;
    }

    const providerPlan = await this.providerPlan({
      message: input.message,
      normalized,
      user: input.user,
      pageContext: input.pageContext,
      state,
    });

    if (providerPlan && providerPlan.confidence >= 0.62) return providerPlan;
    return local;
  }
}
