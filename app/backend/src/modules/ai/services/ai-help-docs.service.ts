import { Injectable } from '@nestjs/common';

type HelpDoc = {
  id: string;
  module: string;
  title: string;
  keywords: string[];
  answer: string;
};

const HELP_DOCS: HelpDoc[] = [
  {
    id: 'pos-send-kot-bot',
    module: 'POS',
    title: 'Send KOT/BOT',
    keywords: ['kot', 'bot', 'send order', 'send kot', 'send bot', 'kitchen', 'bar', 'place order'],
    answer:
      'To send KOT/BOT, open POS, select a table or take-away order, add items, review the unplaced items, then click Send KOT/BOT and confirm. Kitchen-routed items go to KOT and bar-routed items go to BOT. After sending, the order becomes placed and stock is reserved by the backend.',
  },
  {
    id: 'billing-final-bill',
    module: 'Billing',
    title: 'Create final bill',
    keywords: ['final bill', 'invoice', 'tax invoice', 'billing', 'settle order', 'create bill'],
    answer:
      'To create a final bill, open the placed order from POS, click Billing, review customer/payment details, then confirm the final invoice. Final invoice numbers, VAT, totals, stock deduction, and audit records are handled by the backend and cannot be manually guessed or changed by AI.',
  },
  {
    id: 'bill-archive-reprint',
    module: 'Bill Archive',
    title: 'Find or reprint bill',
    keywords: ['old bill', 'bill archive', 'reprint', 'print copy', 'invoice copy', 'find bill'],
    answer:
      'To find or reprint an old bill, open Bill Archive, use date/status/search filters, open the bill, then choose Print. Reprints should show the correct copy/reprint count and should be logged for audit.',
  },
  {
    id: 'inventory-low-stock',
    module: 'Inventory',
    title: 'Check low stock',
    keywords: ['low stock', 'stock low', 'inventory', 'stock finish', 'reserved stock', 'available stock'],
    answer:
      'To check low stock, open Inventory and review the summary/low-stock indicators. Available stock should consider current stock minus reserved stock. KOT/BOT reserves stock first, and final billing deducts stock permanently.',
  },
  {
    id: 'menu-add-item',
    module: 'Menu',
    title: 'Add menu item',
    keywords: ['add item', 'menu item', 'create menu', 'price', 'category', 'department', 'kot route', 'bot route'],
    answer:
      'To add a menu item, open Menu, choose the correct department/category/type, add the item name, price, availability, and production route. Kitchen items should route to KOT and bar items should route to BOT.',
  },
  {
    id: 'payments-cash-drawer',
    module: 'Payments',
    title: 'Cash drawer workflow',
    keywords: ['cash drawer', 'open cash', 'close cash', 'cash in', 'cash out', 'settlement', 'cash mismatch'],
    answer:
      'Cash drawer should be managed from Payments. Open the session, record cash in/out when needed, collect payments through the billing flow, and close the session after counting cash. Any mismatch should be reviewed and logged.',
  },
  {
    id: 'void-restriction',
    module: 'POS / Billing',
    title: 'Void restrictions',
    keywords: ['void', 'delete bill', 'cancel item', 'remove placed item', 'permission'],
    answer:
      'Void/delete actions are restricted. AI can guide you, but it cannot void, delete, refund, change VAT, change stock, or modify invoices directly. Use the proper screen, enter a reason, and make sure your role has permission. The backend must log the action.',
  },
  {
    id: 'reports-sales',
    module: 'Reports',
    title: 'Sales reports',
    keywords: ['sales report', 'today sales', 'date sales', 'total sale', 'payment breakdown', 'top item'],
    answer:
      'Sales reports should come from finalized invoices and payment records. For restaurant accuracy, date-based sales should prefer Business Day records when available, because some businesses close after midnight.',
  },
  {
    id: 'roles-permissions',
    module: 'Security',
    title: 'Role permissions',
    keywords: ['role', 'permission', 'owner', 'manager', 'cashier', 'waiter', 'kitchen', 'bar', 'accountant'],
    answer:
      'Softzeno uses role-based permissions. Owners and managers have broader access, cashiers handle billing/payments, waiters work with orders/tables, kitchen/bar users focus on production tickets, and accountants can access finance/reporting modules depending on business settings.',
  },
];

@Injectable()
export class AiHelpDocsService {
  search(message: string, limit = 3) {
    const text = message.toLowerCase();
    const scored = HELP_DOCS.map((doc) => {
      let score = 0;
      for (const keyword of doc.keywords) {
        if (text.includes(keyword)) score += keyword.length > 8 ? 3 : 2;
      }
      if (text.includes(doc.module.toLowerCase())) score += 2;
      if (text.includes(doc.title.toLowerCase())) score += 3;
      return { doc, score };
    })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((entry) => entry.doc);

    if (scored.length) return scored;

    return [];
  }

  listSuggestedQuestions() {
    return [
      'How do I send KOT/BOT?',
      'How do I reprint an old bill?',
      'How do I check low stock?',
      'What was today\'s sale?',
      'Show today\'s cash summary.',
      'Which item sold most today?',
    ];
  }
}
