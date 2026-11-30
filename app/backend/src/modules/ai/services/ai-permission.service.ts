import { Injectable } from '@nestjs/common';

export type SoftzenoAiUser = {
  userId?: string;
  id?: string;
  email?: string;
  role?: string;
  businessId?: string;
};

export type AiToolKey =
  | 'help_docs'
  | 'sales_summary'
  | 'top_selling_items'
  | 'low_stock'
  | 'cash_summary'
  | 'bill_search'
  | 'staff_activity'
  | 'table_status'
  | 'order_lookup'
  | 'floor_area_summary'
  | 'table_detail'
  | 'table_bill_lookup'
  | 'menu_summary'
  | 'menu_category_summary'
  | 'ledger_summary';

const HELP_ROLES = new Set([
  'SUPER_ADMIN',
  'SUPPORT_ADMIN',
  'SALES_ADMIN',
  'OWNER',
  'MANAGER',
  'CASHIER',
  'WAITER',
  'KITCHEN',
  'BAR',
  'ACCOUNTANT',
]);

const BUSINESS_DATA_ROLES = new Set(['OWNER', 'MANAGER', 'ACCOUNTANT']);
const CASH_ROLES = new Set(['OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT']);
const BILL_ROLES = new Set(['OWNER', 'MANAGER', 'CASHIER', 'ACCOUNTANT']);
const INVENTORY_ROLES = new Set(['OWNER', 'MANAGER', 'ACCOUNTANT']);
const STAFF_ACTIVITY_ROLES = new Set(['OWNER', 'MANAGER']);
const POS_LIVE_ROLES = new Set(['OWNER', 'MANAGER', 'CASHIER', 'WAITER']);
const MENU_ROLES = new Set(['OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'KITCHEN', 'BAR', 'ACCOUNTANT']);
const LEDGER_ROLES = new Set(['OWNER', 'MANAGER', 'ACCOUNTANT']);

@Injectable()
export class AiPermissionService {
  private normalizeRole(user: SoftzenoAiUser) {
    return String(user.role || '').trim().toUpperCase();
  }

  getUserId(user: SoftzenoAiUser) {
    return user.userId || user.id || null;
  }

  canUseAssistant(user: SoftzenoAiUser) {
    const role = this.normalizeRole(user);
    return Boolean(role && HELP_ROLES.has(role));
  }

  canUseTool(user: SoftzenoAiUser, tool: AiToolKey) {
    const role = this.normalizeRole(user);

    if (tool === 'help_docs') return HELP_ROLES.has(role);
    if (!user.businessId) return false;

    if (tool === 'sales_summary' || tool === 'top_selling_items') return BUSINESS_DATA_ROLES.has(role);
    if (tool === 'low_stock') return INVENTORY_ROLES.has(role);
    if (tool === 'cash_summary') return CASH_ROLES.has(role);
    if (tool === 'bill_search') return BILL_ROLES.has(role);
    if (tool === 'staff_activity') return STAFF_ACTIVITY_ROLES.has(role);
    if (tool === 'ledger_summary') return LEDGER_ROLES.has(role);

    if (
      tool === 'table_status' ||
      tool === 'order_lookup' ||
      tool === 'floor_area_summary' ||
      tool === 'table_detail' ||
      tool === 'table_bill_lookup'
    ) {
      return POS_LIVE_ROLES.has(role);
    }

    if (tool === 'menu_summary' || tool === 'menu_category_summary') return MENU_ROLES.has(role);

    return false;
  }

  explainDenied(tool: AiToolKey) {
    if (tool === 'help_docs') return 'You do not have access to Softzeno AI help from this account.';
    if (tool === 'sales_summary' || tool === 'top_selling_items') return 'Sales insights are available only to Owner, Manager, or Accountant roles.';
    if (tool === 'low_stock') return 'Inventory insights are available only to Owner, Manager, or Accountant roles.';
    if (tool === 'cash_summary') return 'Cash drawer insights are available only to Owner, Manager, Cashier, or Accountant roles.';
    if (tool === 'bill_search') return 'Bill search is available only to Owner, Manager, Cashier, or Accountant roles.';
    if (tool === 'staff_activity') return 'Staff activity insights are available only to Owner or Manager roles.';
    if (tool === 'ledger_summary') return 'Ledger insights are available only to Owner, Manager, or Accountant roles.';

    if (
      tool === 'table_status' ||
      tool === 'order_lookup' ||
      tool === 'floor_area_summary' ||
      tool === 'table_detail' ||
      tool === 'table_bill_lookup'
    ) {
      return 'Live floor, table, and order insights are available only to Owner, Manager, Cashier, or Waiter roles.';
    }

    if (tool === 'menu_summary' || tool === 'menu_category_summary') return 'Menu insights are available only to authorized business users.';

    return 'Your role does not have permission for this AI request.';
  }

  isRestrictedAction(message: string) {
    const text = String(message || '').toLowerCase().trim();

    if (/\b(how|how to|guide|explain|teach|show me how|steps|process|can i|where do i)\b/.test(text)) {
      return false;
    }

    const patterns = [
      /\bvoid\b.*\b(bill|invoice|order|item|payment)\b/,
      /\bdelete\b.*\b(bill|invoice|order|payment|stock|user)\b/,
      /\bchange\b.*\b(vat|tax|ird|invoice number|stock|cash drawer|role|permission)\b/,
      /\bedit\b.*\b(vat|tax|ird|invoice|stock|cash drawer|role|permission)\b/,
      /\bsettle\b.*\b(payment|cash|drawer)\b/,
      /\brefund\b.*\b(payment|bill|invoice)\b/,
      /\bopen\b.*\bcash drawer\b/,
      /\bclose\b.*\bcash drawer\b/,
    ];

    return patterns.some((pattern) => pattern.test(text));
  }
}
