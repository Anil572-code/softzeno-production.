import { Injectable } from "@nestjs/common";

@Injectable()
export class AiGroundedKnowledgeService {
  moduleAnswer(moduleKey: string, role: string) {
    return this.pageAnswer(moduleKey, role);
  }

  billCheckingAnswer(dateReference: string | null, role: string) {
    const dateLabel = dateReference || "the required date";
    return [
      `To check finalized bills for ${dateLabel}:`,
      "",
      "1. Open Bill Archive.",
      `2. Set the bill date filter to ${dateLabel}.`,
      "3. Apply any additional filter such as invoice number, customer, table, or payment status when needed.",
      "4. Open a result to review the finalized bill and its linked payment information.",
      "",
      "You can also ask the AI to show or count bills for a date. Live bill results come from the Softzeno backend and remain limited by your permissions.",
      "",
      `Current role: ${role}.`,
    ].join("\n");
  }

  lowStockCheckingAnswer(role: string) {
    return [
      "To check low-stock items:",
      "",
      "1. Open Inventory.",
      "2. Use the low-stock view or filter.",
      "3. Review each item's available stock, unit, and configured low-stock limit.",
      "4. Open an item when you need to inspect its stock details or movement history.",
      "",
      "An item is treated as low stock when its available quantity is at or below its configured low-stock limit.",
      "",
      `Current role: ${role}. Stock changes still require the appropriate backend permission.`,
    ].join("\n");
  }

  orderTakingAnswer(role: string) {
    return [
      "To take an order in Softzeno:",
      "",
      "1. Open POS.",
      "2. Choose the correct table or take-away flow.",
      "3. Add the required menu items and quantities.",
      "4. Review the order before sending it.",
      "5. Send KOT/BOT so configured kitchen or bar preparation can begin.",
      "6. Continue to provisional bill or final billing when the order is ready.",
      "",
      `Current role: ${role}. Available order and billing controls still depend on backend permissions and the current business-day state.`,
    ].join("\n");
  }

  provisionalBillAnswer(role: string) {
    return [
      "To prepare a provisional bill:",
      "",
      "1. Open the correct table or take-away order in POS.",
      "2. Review the order and its sent KOT/BOT items.",
      "3. Choose the provisional-bill action from the available billing controls.",
      "4. Review or print the provisional bill for the guest.",
      "",
      "A provisional bill is for review and does not replace the final invoice workflow.",
      "",
      `Current role: ${role}. The action is available only when the backend permits it.`,
    ].join("\n");
  }

  finalBillingAnswer(role: string) {
    return [
      "To complete final billing:",
      "",
      "1. Open the correct table or take-away order in POS.",
      "2. Review the final order items, quantities, discounts, and KOT/BOT state.",
      "3. Add customer tax details when they are required.",
      "4. Select the permitted payment method or split-payment flow.",
      "5. Review the final totals and confirm final billing.",
      "",
      "Final billing creates the protected finalized bill record, so it must remain permission-controlled and audited.",
      "",
      `Current role: ${role}.`,
    ].join("\n");
  }

  kotBotAnswer(kind: "KOT" | "BOT" | "BOTH") {
    const label = kind === "KOT" ? "KOT" : kind === "BOT" ? "BOT" : "KOT/BOT";
    return [
      `${label} is the preparation-ticket workflow used after order items are reviewed in POS.`,
      "",
      "KOT routes configured kitchen items. BOT routes configured bar items. The actual destination depends on the menu and printer/routing configuration.",
      "",
      "Send the ticket only after confirming the items and quantities on the correct order.",
    ].join("\n");
  }

  salesExplanationAnswer() {
    return [
      "Softzeno sales answers use finalized invoice data from approved backend tools.",
      "",
      "You can ask for a period such as today, yesterday, this week, this month, or an explicit date. You can also ask for top-selling items or request a comparison and sales analysis.",
      "",
      "Examples:",
      "- Show today's sales.",
      "- Compare today with yesterday.",
      "- Which items sold most this month?",
      "- What can we do to improve sales?",
    ].join("\n");
  }

  businessDayDefinitionAnswer() {
    return [
      "A business day is Softzeno's operational accounting period for an outlet.",
      "",
      "It begins with Day In and ends with Day Out. Orders, finalized bills, payments, cash movements, and terminal cash sessions are assigned to that business day so daily operations can be checked and closed consistently.",
      "",
      "A business day can follow the outlet's configured cutoff time and timezone, so it is not always identical to the calendar date shown on a device.",
    ].join("\n");
  }

  addTableAnswer(role: string) {
    return [
      "To add a table on the Tables page:",
      "",
      "1. Open Tables and select the floor area where the table belongs.",
      "2. Open the layout editor for that area.",
      "3. Choose Add Items and select a table preset.",
      "4. Softzeno creates the table with the next available table name and places it in a free position on the floor canvas.",
      "5. Select the new table to adjust its name, seats, shape, size, position, appearance, or other available properties.",
      "6. Save the layout changes before leaving the editor.",
      "",
      `Current role: ${role}. Creating and editing tables still requires the relevant backend permission.`,
    ].join("\n");
  }

  addAreaAnswer(role: string) {
    return [
      "To add a floor area on the Tables page:",
      "",
      "1. Open Tables and choose Areas.",
      "2. In Manage Floor Areas, choose New Area.",
      "3. Enter the area name, such as Rooftop, Garden, or VIP.",
      "4. Select a floor-size preset or enter a custom width and height.",
      "5. Choose Create Area.",
      "6. Select the new area and open its layout editor to add tables and other floor items.",
      "",
      "An area can be deleted only when it contains no tables.",
      "",
      `Current role: ${role}. Area management still requires the relevant backend permission.`,
    ].join("\n");
  }

  businessDayExecutionBoundary(
    kind: "DAY_IN" | "DAY_OUT" | "BOTH",
    role: string,
  ) {
    const action =
      kind === "DAY_IN"
        ? "Day In"
        : kind === "DAY_OUT"
          ? "Day Out"
          : "Day In or Day Out";
    return [
      `I can explain and prepare the ${action} workflow, but I will not confirm this protected action from chat in the current version.`,
      "",
      this.businessDayAnswer(kind, role),
    ].join("\n");
  }

  businessDayAnswer(kind: "DAY_IN" | "DAY_OUT" | "BOTH", role: string) {
    if (kind === "DAY_IN") return this.dayInAnswer(role);
    if (kind === "DAY_OUT") return this.dayOutAnswer(role);
    return [this.dayInAnswer(role), "", this.dayOutAnswer(role)].join("\n");
  }

  pageAnswer(pageContext: string | undefined, role: string) {
    const page = this.normalizePage(pageContext);

    switch (page) {
      case "operations":
        return [
          "This is the Operations page, the control center for each outlet business day.",
          "",
          "Main responsibilities:",
          "1. Open Day In after selecting the outlet and terminal.",
          "2. Count opening cash and verify the system-resolved business date.",
          "3. Review the active business day, cash session, summaries, and close checks.",
          "4. Resolve running orders, unsettled invoices, and pending E-Wallet, Card or Cheque clearing before Day Out.",
          "5. Count closing cash, explain any variance, and confirm Day Out.",
          "",
          `Your current role is ${role}. Available controls still depend on backend permissions and the selected outlet/terminal.`,
        ].join("\n");
      case "pos":
      case "pos/takeaway":
        return [
          "This is the POS workspace.",
          "",
          "Use it to select a table or take-away flow, add menu items, send KOT/BOT, review the order, prepare a provisional bill, collect payment, and complete final billing.",
          "",
          "The exact actions available depend on the selected outlet, terminal, business-day state, and your permissions.",
        ].join("\n");
      case "bill-archive":
        return "This is Bill Archive. Use it to search finalized and historical bills, inspect bill/payment details, and perform allowed reprint or copy workflows without editing the original finalized record.";
      case "payments":
        return "This is Payments. It covers payment collections, cash drawer activity, cash in/out, expected versus counted cash, and settlement records. Sensitive actions remain permission-controlled and audited.";
      case "inventory":
        return "This is Inventory. Use it to review stock, low-stock limits, units, availability, and stock movements. Read-only AI questions may use approved inventory tools; adjustments must use authorized workflows.";
      case "tables":
        return "This is Tables. It shows floor areas and table status such as free, occupied, reserved, or billed, and helps staff open the correct table workflow.";
      case "orders":
      case "operations/open-orders":
        return "This is the Orders workspace. Use it to review active orders, sent KOT/BOT items, billed orders, take-away orders, and order progress before settlement.";
      case "ledger":
        return "This is Ledger. It tracks business accounts, credit, receivables, payables, collections, and settlement history. Financial changes require the appropriate permission and audit trail.";
      case "reports":
        return "This is Reports. It provides verified summaries for sales, items, payments, stock, and operations. Live figures should always come from backend reporting tools.";
      case "menu":
        return "This is Menu. It controls sellable items, categories, prices, visibility, and kitchen/bar routing used by POS and KOT/BOT.";
      case "ird":
        return "This is the IRD/Fiscal area. It contains compliance-sensitive invoice, tax, fiscal, and audit information. The AI may explain or read permitted data but must not alter protected fiscal records.";
      case "settings":
        return "This is Settings. It manages business configuration, outlets, terminals, users, roles, permissions, printers, billing preferences, and operation rules.";
      case "dashboard":
        return "This is the Dashboard. It provides a high-level view of the current Softzeno workspace and links to operational modules. Live figures should come from approved backend tools.";
      default:
        return [
          "This is a Softzeno workspace page.",
          "",
          "I can explain the page more precisely when the application sends its route, selected outlet/terminal, visible actions, and current selection as structured page context.",
        ].join("\n");
    }
  }

  private dayInAnswer(role: string) {
    return [
      "To start a business day with Day In:",
      "",
      "1. Open Operations → Day In / Out.",
      "2. Select the correct outlet and terminal.",
      "3. Verify the business date shown by Softzeno. The date, cutoff time, and timezone are resolved from the outlet settings.",
      "4. Open the cash-count portal and count the physical opening cash by denomination.",
      "5. Review the counted opening amount and confirm Day In.",
      "",
      "After confirmation, Softzeno opens the outlet business day and the terminal cash session. POS, billing, and cash operations can then continue.",
      "",
      "Softzeno will block Day In when another business day is still open, the selected date does not match the system-resolved business date, or an open cash session belongs to another business day.",
      "",
      `Current role: ${role}. Day In is available only when your backend permissions allow it.`,
    ].join("\n");
  }

  private dayOutAnswer(role: string) {
    return [
      "To close a business day with Day Out:",
      "",
      "1. Open Operations → Day In / Out.",
      "2. Run the close check.",
      "3. Resolve blockers such as running orders, unsettled invoices, and pending E-Wallet, Card or Cheque clearing.",
      "4. Open the closing cash-count portal and count the physical drawer.",
      "5. Review expected cash versus counted cash. Add a variance reason when they differ.",
      "6. Confirm Day Out after all required checks pass.",
      "",
      "During Day Out, Softzeno finalizes the business day, closes the current cash session, and preserves the cash audit trail.",
      "",
      `Current role: ${role}. Day Out is available only when your backend permissions allow it.`,
    ].join("\n");
  }

  private normalizePage(pageContext: string | undefined) {
    return String(pageContext || "")
      .toLowerCase()
      .replace(/^https?:\/\/[^/]+/i, "")
      .replace(/[?#].*$/, "")
      .replace(/^\/+|\/+$/g, "")
      .replace(/^app\//, "")
      .trim();
  }
}
