import { Injectable } from '@nestjs/common';
import { AiClassifiedIntent } from './ai-intent-classifier.service';
import { SoftzenoAiUser } from './ai-permission.service';

@Injectable()
export class AiAnswerComposerService {
  composeLocalAnswer(classification: AiClassifiedIntent, user: SoftzenoAiUser, pageContext?: string) {
    const role = String(user?.role || 'USER').toUpperCase();
    const page = String(pageContext || 'system').trim() || 'system';

    if (classification.intent === 'GREETING') {
      return [
        'I am doing well and ready to help with Softzeno.',
        '',
        `Current page: ${page}`,
        `Your role: ${role}`,
        '',
        'You can ask me about tables, orders, bills, stock, cash, payments, reports, settings, or how to use this page.',
      ].join('\n');
    }

    if (classification.intent === 'IDENTITY') {
      return [
        'I am Softzeno AI Agent.',
        '',
        'I help users understand Softzeno, check permitted live business data, and guide safe POS/RMS/HMS workflows.',
        `Your current role is ${role}.`,
      ].join('\n');
    }

    if (classification.intent === 'AGENT_CAPABILITIES') {
      return [
        'I can assist you in Softzeno like a read-only business copilot.',
        '',
        'What I can do:',
        '1. Explain screens and workflows such as POS, KOT/BOT, inventory, payments, reports, settings, and operations.',
        '2. Read permitted live data such as table status, running orders, bills, low stock, cash summary, and sales reports.',
        '3. Suggest next steps and guide authorized users through sensitive actions safely.',
        '',
        'What I do not do from chat:',
        '- Directly void bills or orders',
        '- Edit invoices, VAT/IRD records, stock, users, roles, or permissions',
        '- Open or close the cash drawer directly',
      ].join('\n');
    }

    if (classification.intent === 'READ_ONLY_INFO') {
      return [
        'Yes. For protected business records, I work in read-and-guide mode.',
        '',
        'I can inspect permitted data, explain problems, suggest next steps, and guide authorized users.',
        'I cannot directly change invoices, VAT/IRD records, cash drawer, stock, users, roles, or permissions from chat.',
      ].join('\n');
    }

    if (classification.intent === 'PASSWORD_SECURITY') {
      return [
        'I cannot view, reveal, or recover passwords.',
        'Use the approved password reset/change flow from Softzeno settings or ask an authorized admin/owner to reset the account.',
      ].join('\n');
    }

    if (classification.intent === 'CURRENT_ROLE') {
      return `Your current Softzeno role is ${role}.`;
    }

    if (classification.intent === 'CURRENT_DATE_TIME') {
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
      return `Current Nepal date/time: ${value}.`;
    }

    if (classification.intent === 'BILL_AUDIT') {
      return [
        'Yes. I can help audit a bill safely.',
        '',
        'Send me the invoice code, bill number, customer name/PAN, or bill date.',
        'I can help check amount, payment, customer details, VAT/PAN, print/reprint status, and audit notes based on your role.',
      ].join('\n');
    }

    if (classification.intent === 'SAFE_ACTION_GUIDANCE') {
      return [
        'I can guide you, but the final action must be done from the correct Softzeno screen by an authorized user.',
        '',
        'Safe void flow:',
        '1. Open the related POS order or bill screen.',
        '2. Select the item/order/bill that needs correction.',
        '3. Use Void/Cancel only if your role is allowed.',
        '4. Enter a clear reason.',
        '5. Confirm only after checking stock, billing, and audit impact.',
        '',
        'Softzeno should keep this action in audit logs. I cannot perform the void directly from chat.',
      ].join('\n');
    }

    if (classification.intent === 'IRD_COMPLIANCE_INFO') {
      return [
        'Softzeno is being built with IRD/fiscal-safe workflows in mind, including VAT/PAN records, invoice audit, void/reprint controls, and reporting structure.',
        '',
        'Do not claim official IRD certification unless the business has completed the official approval/certification process and has documents to prove it.',
        'I can guide users through IRD-safe records, but legal certification status must be verified from official business documents.',
      ].join('\n');
    }

    return null;
  }

  composeNotImplemented(intent: string) {
    const map: Record<string, string> = {
      INVENTORY_ITEM_LOOKUP: 'I understood this as a stock/inventory request. The next backend tool should connect this to InventoryItem and stock batches. For now, you can ask: "Show low stock items".',
      RECIPE_LOOKUP: 'I understood this as a recipe or mapping request. The next backend tool should connect this to InventoryRecipeIngredient, MenuItem, and InventoryItem.',
      SUPPLIER_PAYABLES: 'I understood this as supplier payable lookup. The next backend tool should connect this to Ledger accounts and supplier balances.',
      CREDIT_HOLDERS: 'I understood this as credit holder lookup. The next backend tool should connect this to Ledger receivable accounts.',
      BEST_SALES_DAY: 'I understood this as best sales day analytics. The next backend tool should aggregate finalized invoices by date.',
    };

    return map[intent] || 'I understood the request, but this tool is not connected yet.';
  }
}