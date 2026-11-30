import { Injectable } from '@nestjs/common';
import { SoftzenoAiUser } from './ai-permission.service';
export type DomainKnowledgeAnswer = {
  answer: string;
  sources: Array<{
    tool: string;
    source: string;
    module?: string;
    title?: string;
  }>;
  suggestedQuestions?: string[];
};
type KnowledgeRecord = {
  id: string;
  module: string;
  title: string;
  aliases: string[];
  keywords: string[];
  answer: string[];
  suggestions?: string[];
};
@Injectable()
export class AiDomainKnowledgeService {
  private readonly defaultSuggestions = [
    'How do I take an order?',
    'How do I send KOT/BOT?',
    'How do I map recipe?',
    'How do I add a ledger account?',
    'Show today sales',
    'Find bill from 20 June',
  ];
  private readonly records: KnowledgeRecord[] = [
    {
      id: 'dashboard-overview',
      module: 'Dashboard',
      title: 'Dashboard overview',
      aliases: ['dashboard', 'home page', 'business overview', 'overview page'],
      keywords: ['dashboard', 'overview', 'home', 'kpi', 'business overview', 'today sales', 'revenue trend', 'alerts'],
      answer: [
        'Dashboard is the main overview page of Softzeno.',
        'It helps owners and managers quickly understand the business status.',
        'You can use it to see sales summary, open orders, active tables, revenue trend, top products, alerts, logged-in user details, and quick business signals.',
        'For deeper work, open the related module such as POS, Inventory, Payments, Reports, or Operations.',
      ],
      suggestions: ['What was today’s sale?', 'Show low stock items', 'Open POS page'],
    },
    {
      id: 'pos-overview',
      module: 'POS',
      title: 'POS page',
      aliases: ['pos', 'pos page', 'billing page', 'checkout counter', 'counter'],
      keywords: ['pos', 'order', 'orders', 'table order', 'take order', 'billing', 'checkout', 'settle', 'invoice'],
      answer: [
        'POS is the main order and billing screen.',
        'Use it to select a table or take-away order, add menu items, send KOT/BOT, apply payments, and settle the final invoice.',
        'Normal flow: select table → add items → send KOT/BOT → prepare order → settle/invoice → collect payment.',
        'Placed items are controlled by backend order rules, so finalized invoices and stock movements stay safe.',
      ],
      suggestions: ['How do I take an order?', 'How do I send KOT/BOT?', 'How do I create a final bill?'],
    },
    {
      id: 'take-order-workflow',
      module: 'POS',
      title: 'Take order workflow',
      aliases: ['take order', 'take orders', 'new order', 'start order', 'customer order'],
      keywords: ['take order', 'take orders', 'new order', 'start order', 'how to order', 'add order'],
      answer: [
        'To take an order in Softzeno:',
        '1. Open POS.',
        '2. Select a free table or create a take-away order.',
        '3. Add menu items from the item list.',
        '4. Check quantity, notes, and unplaced items.',
        '5. Click Send KOT/BOT and confirm.',
        '6. Kitchen items go to KOT and bar items go to BOT.',
        '7. When the customer is ready, open the order again and settle/invoice.',
      ],
      suggestions: ['How do I send KOT/BOT?', 'How do I settle a bill?', 'What is KOT?'],
    },
    {
      id: 'kot-bot-overview',
      module: 'KOT/BOT',
      title: 'KOT and BOT',
      aliases: ['kot', 'bot', 'kitchen order ticket', 'bar order ticket', 'send kot', 'send bot'],
      keywords: ['kot', 'bot', 'kitchen order', 'bar order', 'send kot', 'send bot', 'print kot', 'print bot'],
      answer: [
        'KOT means Kitchen Order Ticket. It sends food items to the kitchen.',
        'BOT means Bar Order Ticket. It sends drinks or bar-routed items to the bar.',
        'To send KOT/BOT, open POS, select a table or take-away order, add items, review unplaced items, then click Send KOT/BOT.',
        'After sending, the order becomes placed and backend stock is reserved.',
      ],
      suggestions: ['Is BOT necessary?', 'How do I send KOT/BOT?', 'What is KOT?'],
    },
    {
      id: 'bot-necessity',
      module: 'KOT/BOT',
      title: 'BOT necessity',
      aliases: ['bot necessary', 'is bot needed', 'bot required', 'bot important'],
      keywords: ['bot necessary', 'bot needed', 'bot required', 'bot important', 'bar ticket required'],
      answer: [
        'BOT is necessary only when the business has bar-routed items.',
        'Use BOT when drinks or bar items should go separately to the bar team or bar printer.',
        'If the restaurant has no bar section, BOT can stay unused and KOT may be enough.',
      ],
      suggestions: ['What is BOT?', 'How do I set item route?', 'How do I send KOT/BOT?'],
    },
    {
      id: 'menu-overview',
      module: 'Menu',
      title: 'Menu management',
      aliases: ['menu', 'menu page', 'menu item', 'items', 'add item', 'kitchen item', 'bar item'],
      keywords: ['menu', 'menu item', 'add item', 'kitchen item', 'bar item', 'category', 'department', 'type', 'route'],
      answer: [
        'Menu is where you manage sellable items.',
        'Use it to create departments, categories, types, and menu items with price, availability, visibility, and KOT/BOT route.',
        'Kitchen items should route to KOT. Bar items should route to BOT.',
        'After saving, the item appears in POS based on its availability and visibility settings.',
      ],
      suggestions: ['I want to add kitchen items', 'How do I map recipe?', 'How do I set KOT/BOT route?'],
    },
    {
      id: 'add-kitchen-item',
      module: 'Menu',
      title: 'Add kitchen item',
      aliases: ['add kitchen item', 'add kitchen items', 'create kitchen item', 'food item'],
      keywords: ['add kitchen item', 'kitchen items', 'food item', 'route kitchen', 'route kot'],
      answer: [
        'To add a kitchen item:',
        '1. Open Menu.',
        '2. Choose or create the correct department, category, and type.',
        '3. Add the item name and selling price.',
        '4. Set the production route as Kitchen/KOT.',
        '5. Keep it available and visible if it should appear in POS.',
        '6. Save the item.',
        'After this, the item can be ordered from POS and sent to KOT.',
      ],
      suggestions: ['How do I map recipe?', 'How do I add bar items?', 'How do I send KOT?'],
    },
    {
      id: 'inventory-overview',
      module: 'Inventory',
      title: 'Inventory overview',
      aliases: ['inventory', 'stock', 'stock page', 'inventory page'],
      keywords: ['inventory', 'stock', 'low stock', 'stock movement', 'wastage', 'supplier', 'purchase'],
      answer: [
        'Inventory is used to manage stock items and stock movement.',
        'It helps track kitchen/bar stock, low-stock alerts, supplier details, stock actions, recipe mapping, movements, wastage, and audit-safe adjustments.',
        'KOT/BOT can reserve stock, and final invoices can deduct stock based on recipe mapping.',
      ],
      suggestions: ['Show low stock items', 'How do I map recipe?', 'How do I add stock movement?'],
    },
    {
      id: 'recipe-mapping',
      module: 'Inventory',
      title: 'Recipe mapping',
      aliases: ['recipe mapping', 'map recipe', 'map items', 'map item', 'recipe map', 'ingredient mapping', 'bom'],
      keywords: ['recipe', 'recipe mapping', 'map recipe', 'map item', 'map items', 'ingredient', 'ingredients', 'bom', 'menu stock'],
      answer: [
        'Recipe mapping connects a menu item with the stock ingredients used to prepare it.',
        'To map a recipe:',
        '1. Open Inventory.',
        '2. Go to Recipe Mapping.',
        '3. Select the menu item.',
        '4. Add stock ingredients with quantity and unit.',
        '5. Save the recipe.',
        'After mapping, KOT/BOT can reserve stock and final billing can deduct stock correctly.',
      ],
      suggestions: ['How do I add stock item?', 'Show low stock items', 'How does stock deduction work?'],
    },
    {
      id: 'payments-cash-drawer',
      module: 'Payments',
      title: 'Payments and cash drawer',
      aliases: ['payments', 'payment', 'cash drawer', 'cash summary', 'cash mismatch'],
      keywords: ['payments', 'cash drawer', 'cash summary', 'cash mismatch', 'settlement', 'qr', 'card', 'cash in', 'cash out'],
      answer: [
        'Payments manages customer collections, cash drawer, cash in/out, settlement, and payment audit records.',
        'Use it to review Cash, E-Wallet, Card, Bank Transfer, Cheque, Credit / Account, drawer sessions, mismatches and payment summaries. Historical Legacy QR is read-only compatibility evidence.',
        'Cash drawer should be opened before cash billing and counted before closing the business day.',
      ],
      suggestions: ['Show today cash summary', 'Is there cash mismatch today?', 'How do I close cash drawer?'],
    },
    {
      id: 'ledger-overview',
      module: 'Ledger',
      title: 'Ledger accounts',
      aliases: ['ledger', 'ledger account', 'account ledger', 'add ledger account'],
      keywords: ['ledger', 'ledger account', 'account', 'receivable', 'payable', 'customer account', 'supplier account'],
      answer: [
        'Ledger is used to manage business accounts such as customers, suppliers, receivables, payables, and settlement records.',
        'To add a ledger account, open Ledger, choose Add Account, enter the account name, type, contact details if required, and save.',
        'Ledger should be used carefully because it affects financial tracking and outstanding balances.',
      ],
      suggestions: ['How do I collect ledger payment?', 'Show pending ledger balances', 'How do I add supplier?'],
    },
    {
      id: 'bill-archive',
      module: 'Bill Archive',
      title: 'Bill archive and reprint',
      aliases: ['bill archive', 'old bill', 'find bill', 'reprint bill', 'invoice search'],
      keywords: ['bill archive', 'old bill', 'find bill', 'reprint', 'invoice', 'invoice code', 'bill search'],
      answer: [
        'Bill Archive is used to find finalized bills and reprint invoices.',
        'You can search by date, invoice code, customer details, payment mode, or bill status depending on available records.',
        'Reprints should be logged so invoice copies stay audit-safe.',
      ],
      suggestions: ['Find bill from 20 June', 'Find invoice code 000082', 'How do I reprint bill?'],
    },
    {
      id: 'operations-day-close',
      module: 'Operations',
      title: 'Operations and day close',
      aliases: ['operations', 'day close', 'business day', 'close day', 'open day'],
      keywords: ['operations', 'day close', 'business day', 'open day', 'close day', 'blocker', 'day in', 'day out'],
      answer: [
        'Operations controls the business day flow.',
        'Use it to open/close business day, review open orders, check billed pending, check digital pending, count cash, and confirm close blockers.',
        'A day should not close until open orders, pending settlements, and cash count issues are resolved.',
      ],
      suggestions: ['What blocks day close?', 'Show today cash summary', 'Show open orders'],
    },
    {
      id: 'reports-overview',
      module: 'Reports',
      title: 'Reports',
      aliases: ['reports', 'report', 'sales report', 'top items', 'best selling'],
      keywords: ['reports', 'sales report', 'top item', 'best selling', 'most selling', 'item sales', 'revenue', 'summary'],
      answer: [
        'Reports show business performance from finalized invoices and related payment records.',
        'You can ask for today sales, yesterday sales, date-wise sales, top-selling items, payment-mode summary, stock performance, and operational summaries.',
        'For accurate restaurant reporting, business-day records should be preferred when available.',
      ],
      suggestions: ['What was today’s sale?', 'Top selling items today', 'Sales by payment mode'],
    },
    {
      id: 'settings-overview',
      module: 'Settings',
      title: 'Settings',
      aliases: ['settings', 'business profile', 'printer settings', 'user settings', 'roles'],
      keywords: ['settings', 'business profile', 'printer', 'users', 'roles', 'permissions', 'tax', 'vat', 'pan'],
      answer: [
        'Settings is used to configure the business profile, users, roles, permissions, tax/PAN/VAT details, printers, outlets, and system preferences.',
        'Sensitive settings should only be changed by authorized roles because they affect billing, compliance, and access control.',
      ],
      suggestions: ['How do I update business profile?', 'How do I add user role?', 'How do I update printer IP?'],
    },
    {
      id: 'ird-fiscal',
      module: 'IRD / Fiscal',
      title: 'IRD and fiscal records',
      aliases: ['ird', 'fiscal', 'vat', 'pan', 'tax invoice', 'tax'],
      keywords: ['ird', 'fiscal', 'vat', 'pan', 'tax invoice', 'invoice compliance', 'audit'],
      answer: [
        'IRD/Fiscal is used for tax-safe invoice summaries, VAT/PAN details, invoice audit, and compliance reporting.',
        'Finalized invoice records should not be edited casually. Corrections should follow audit-safe flows such as void, adjustment, or authorized reprint depending on the rule.',
      ],
      suggestions: ['Show today IRD summary', 'Find bill by PAN', 'How does VAT work?'],
    },
  ];
  answer(message: string, user: SoftzenoAiUser, pageContext?: string): DomainKnowledgeAnswer | null {
    const normalized = this.normalize(message);
    const page = String(pageContext || 'system').trim() || 'system';
    const role = String(user?.role || 'USER').toUpperCase();
    if (!normalized) return null;
    const direct = this.directAnswer(normalized, page, role);
    if (direct) return direct;
    const ranked = this.records
      .map((record) => ({
        record,
        score: this.scoreRecord(normalized, record),
      }))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score);
    const best = ranked[0];
    if (!best || best.score < 3) return null;
    return {
      answer: best.record.answer.join('\n'),
      sources: [
        {
          tool: 'domain-knowledge',
          source: best.record.id,
          module: best.record.module,
          title: best.record.title,
        },
      ],
      suggestedQuestions: best.record.suggestions || this.defaultSuggestions,
    };
  }
  private directAnswer(text: string, page: string, role: string): DomainKnowledgeAnswer | null {
    const source = (name: string, title: string, module = 'Softzeno') => [
      { tool: 'domain-knowledge', source: name, module, title },
    ];
    if (this.has(text, /\b(who are you|what are you|your name|softzeno ai|ai agent)\b/)) {
      return {
        answer: [
          'I am Softzeno AI Agent.',
          `I help users inside ${page} with POS/RMS/HMS tasks, business answers, and safe system guidance.`,
          `You are signed in as ${role}, so I only show information your role is allowed to access.`,
        ].join('\n'),
        sources: source('identity', 'Softzeno AI Agent'),
        suggestedQuestions: this.defaultSuggestions,
      };
    }
    if (this.has(text, /\b(html)\b/)) {
      return {
        answer: [
          'HTML means HyperText Markup Language.',
          'It is used to structure web pages.',
          'Softzeno AI is mainly focused on POS/RMS/HMS workflows, but it can answer short technology basics when they help users understand the system.',
        ].join('\n'),
        sources: source('html-definition', 'HTML definition'),
        suggestedQuestions: this.defaultSuggestions,
      };
    }
    if (this.has(text, /\b(hms)\b/) && this.has(text, /\b(what|meaning|define|is)\b/)) {
      return {
        answer: [
          'HMS means Hotel Management System.',
          'In Softzeno, HMS covers hospitality workflows such as billing, outlets, users, payments, reports, and operations.',
          'For restaurant businesses, Softzeno also works as POS and RMS.',
        ].join('\n'),
        sources: source('hms-definition', 'HMS definition', 'Glossary'),
        suggestedQuestions: ['What is RMS?', 'What is POS?', 'How do I take an order?'],
      };
    }
    if (this.has(text, /\b(rms)\b/) && this.has(text, /\b(what|meaning|define|is)\b/)) {
      return {
        answer: [
          'RMS means Restaurant Management System.',
          'It covers restaurant workflows such as table orders, KOT/BOT, billing, menu, inventory, payments, reports, and day close.',
        ].join('\n'),
        sources: source('rms-definition', 'RMS definition', 'Glossary'),
        suggestedQuestions: ['What is HMS?', 'What is POS?', 'How do I send KOT/BOT?'],
      };
    }
    if (this.has(text, /\b(pos)\b/) && this.has(text, /\b(what|meaning|define|is)\b/)) {
      return {
        answer: [
          'POS means Point of Sale.',
          'In Softzeno, POS is where users take orders, send KOT/BOT, create bills, collect payment, and settle invoices.',
        ].join('\n'),
        sources: source('pos-definition', 'POS definition', 'Glossary'),
        suggestedQuestions: ['How do I take an order?', 'How do I create a bill?', 'What is KOT?'],
      };
    }
    if (this.has(text, /\bkot\b/) && this.has(text, /\b(what|meaning|define|is)\b/)) {
      return {
        answer: [
          'KOT means Kitchen Order Ticket.',
          'It sends food items to the kitchen team so they can prepare the order.',
          'In Softzeno, KOT is created after users confirm Send KOT/BOT from POS.',
        ].join('\n'),
        sources: source('kot-definition', 'KOT definition', 'Glossary'),
        suggestedQuestions: ['How do I send KOT/BOT?', 'What is BOT?', 'Is BOT necessary?'],
      };
    }
    if (this.has(text, /\bbot\b/) && this.has(text, /\b(what|meaning|define|is|necessary|needed|required)\b/)) {
      if (this.has(text, /\b(necessary|needed|required|important|must)\b/)) {
        return {
          answer: [
            'BOT is needed only when the business has bar-routed items.',
            'Use BOT for drinks or bar items that should go separately to a bar printer or bar screen.',
            'If there is no bar section, BOT can stay unused and KOT may be enough.',
          ].join('\n'),
          sources: source('bot-necessity', 'BOT necessity', 'KOT/BOT'),
          suggestedQuestions: ['What is BOT?', 'How do I set item route?', 'How do I send KOT/BOT?'],
        };
      }
      return {
        answer: [
          'BOT means Bar Order Ticket.',
          'It sends drinks or bar-routed items to the bar team.',
          'It helps keep kitchen and bar preparation separate.',
        ].join('\n'),
        sources: source('bot-definition', 'BOT definition', 'Glossary'),
        suggestedQuestions: ['Is BOT necessary?', 'How do I send BOT?', 'How do I add bar item?'],
      };
    }
    if (this.has(text, /\b(language|tech stack|technology|framework|frontend|backend|database|built with)\b/) && this.has(text, /\b(pos|softzeno|software|system)\b/)) {
      return {
        answer: [
          'Softzeno POS is built mainly with TypeScript.',
          'Stack:',
          '- Frontend: Next.js, React, TypeScript, Tailwind CSS',
          '- Backend: NestJS and TypeScript',
          '- Database: PostgreSQL',
          '- ORM: Prisma',
          '- API/Auth: JWT-based production backend APIs',
        ].join('\n'),
        sources: source('tech-stack', 'Softzeno technology stack', 'System'),
        suggestedQuestions: ['What is POS?', 'What is HMS?', 'How does Softzeno work?'],
      };
    }
    return null;
  }
  private scoreRecord(text: string, record: KnowledgeRecord) {
    let score = 0;
    for (const alias of record.aliases) {
      const normalizedAlias = this.normalize(alias);
      if (text === normalizedAlias) score += 8;
      if (text.includes(normalizedAlias)) score += 5;
    }
    for (const keyword of record.keywords) {
      const normalizedKeyword = this.normalize(keyword);
      if (text.includes(normalizedKeyword)) score += 2;
    }
    if (this.has(text, /\b(how|how can|how do|i want|want to|need to|add|create|map|take|send|print|find|reprint|show|what is|what are|explain)\b/)) {
      score += 1;
    }
    return score;
  }
  private normalize(value: string) {
    return String(value || '')
      .toLowerCase()
      .replace(/[?.!,]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/\bwwas\b/g, 'was')
      .replace(/\bisi\b/g, 'is')
      .replace(/\bisis\b/g, 'is')
      .replace(/\bisis\b/g, 'is')
      .replace(/\bwhats\b/g, 'what is')
      .replace(/\bwat\b/g, 'what')
      .replace(/\bsent\b/g, 'send')
      .replace(/\bassitance\b/g, 'assistance')
      .replace(/\brecipie\b/g, 'recipe')
      .replace(/\bmapp\b/g, 'map')
      .trim();
  }
  private has(text: string, pattern: RegExp) {
    return pattern.test(text);
  }
}
