import { Injectable } from "@nestjs/common";
import type { AiRuntimePlan } from "./ai-runtime-types";

@Injectable()
export class AiRuntimeAnswerComposerService {
  suggestedQuestions() {
    return [
      "What was today's sale?",
      "Show low stock items.",
      "Find old bill",
      "How many free tables are there?",
      "What is the bill in T-11?",
      "Show cash summary",
    ];
  }

  composeToolAnswer(plan: AiRuntimePlan, output: any, originalMessage: string) {
    switch (plan.tool) {
      case "business_query":
        return this.businessQuery(output);
      case "sales_summary":
        return this.salesSummary(output);
      case "top_selling_items":
        return this.topSelling(output);
      case "low_stock":
        return this.lowStock(output);
      case "cash_summary":
        return this.cashSummary(output);
      case "bill_search":
        return this.billSearch(output);
      case "bill_summary":
        return this.billSummary(output);
      case "corrected_bill_summary":
        return this.correctedBillSummary(output);
      case "business_reasoning":
        return this.businessReasoning(output);
      case "staff_activity":
        return this.staffActivity(output);
      case "table_status":
        return this.tableStatus(output);
      case "table_detail":
        return this.tableDetail(output);
      case "table_bill_lookup":
        return this.tableBill(output);
      case "order_lookup":
        return this.orderLookup(output);
      case "order_summary":
        return this.orderSummary(output);
      case "floor_area_summary":
        return this.floorArea(output, originalMessage);
      case "table_filter_summary":
        return this.tableFilter(output, originalMessage);
      case "floor_area_comparison":
        return this.areaComparison(output);
      case "menu_summary":
        return this.menuSummary(output);
      case "menu_category_summary":
        return this.menuCategory(output);
      case "inventory_item_lookup":
        return this.inventoryItem(output);
      case "inventory_summary":
        return this.inventorySummary(output, originalMessage);
      case "inventory_restock_suggestion":
        return this.inventoryRestock(output);
      case "ledger_summary":
        return this.ledgerSummary(output);
      case "ledger_due_summary":
        return this.ledgerDueSummary(output);
      case "payment_status_lookup":
        return this.paymentStatus(output);
      default:
        return "I could not prepare a clean answer for that tool output.";
    }
  }

  sourcesFor(plan: AiRuntimePlan) {
    if (plan.tool === "none")
      return [{ tool: "ai-runtime", source: plan.reason }];
    return [{ tool: plan.tool.replace(/_/g, "-"), source: "softzeno-backend" }];
  }

  private businessQuery(output: any) {
    const query = output?.query || {};
    const label =
      output?.label || query?.filters?.dateReference || "the selected period";
    const statuses = Array.isArray(query?.filters?.statuses)
      ? query.filters.statuses.map((value: string) => value.toLowerCase())
      : [];
    const statusText = statuses.length ? `${statuses.join("/")} ` : "";

    switch (output?.kind) {
      case "ORDER_COUNT": {
        const lines = [
          `There are ${this.number(output.count)} ${statusText}order${Number(output.count) === 1 ? "" : "s"} for ${label}.`,
        ];
        if (output.record) {
          lines.push(
            "",
            `Latest matching order: ${output.record.code} - ${output.record.status} - ${output.record.tableName}`,
          );
        }
        return lines.join("\n");
      }
      case "ORDER_LIST": {
        const rows = Array.isArray(output.rows) ? output.rows : [];
        if (!rows.length)
          return `No ${statusText}orders were found for ${label}.`;
        return [
          `${statusText.charAt(0).toUpperCase() + statusText.slice(1)}orders for ${label}: ${output.count}`,
          "",
          ...rows.map(
            (row: any, index: number) =>
              `${index + 1}. ${row.code} - ${row.status} - ${row.tableName}\nCreated: ${this.dateTime(row.createdAt)}${row.invoiceCode ? `\nInvoice: ${row.invoiceCode}` : ""}`,
          ),
        ].join("\n\n");
      }
      case "ORDER_DETAIL": {
        const row = output.record;
        if (!row) return `No matching order was found for ${label}.`;
        const first = query?.sort?.direction === "ASC";
        return [
          `${first ? "First" : "Latest"} matching order`,
          "",
          `Order: ${row.code}`,
          `Status: ${row.status}`,
          `Table: ${row.tableName}`,
          `Created: ${this.dateTime(row.createdAt)}`,
          row.invoiceCode ? `Invoice: ${row.invoiceCode}` : null,
        ]
          .filter(Boolean)
          .join("\n");
      }
      case "ORDER_ITEM_COUNT":
        return `There are ${this.number(output.count)} finalized sold-item records for ${label}.`;
      case "ORDER_ITEM_LIST": {
        const rows = Array.isArray(output.rows) ? output.rows : [];
        if (!rows.length)
          return `No finalized sold items were found for ${label}.`;
        return [
          `Finalized sold items for ${label}: ${this.number(output.count)}`,
          "",
          ...rows.map(
            (row: any, index: number) =>
              `${index + 1}. ${row.itemName} - ${this.number(row.quantity)} qty - ${this.money(row.amount)}\nSold at: ${this.dateTime(row.soldAt)}${row.invoiceCode ? `\nInvoice: ${row.invoiceCode}` : ""}`,
          ),
        ].join("\n\n");
      }
      case "ORDER_ITEM_DETAIL": {
        const row = output.record;
        if (!row) return `No finalized sold item was found for ${label}.`;
        const first = query?.sort?.direction !== "DESC";
        return [
          `${first ? "First" : "Latest"} item sold`,
          "",
          `Item: ${row.itemName}`,
          `Quantity: ${this.number(row.quantity)}`,
          `Amount: ${this.money(row.amount)}`,
          `Sold at: ${this.dateTime(row.soldAt)}`,
          row.orderCode ? `Order: ${row.orderCode}` : null,
          row.invoiceCode ? `Invoice: ${row.invoiceCode}` : null,
        ]
          .filter(Boolean)
          .join("\n");
      }
      case "BILL_COUNT": {
        const lines = [
          `There are ${this.number(output.count)} finalized bill${Number(output.count) === 1 ? "" : "s"} for ${label}.`,
          `Total finalized amount: ${this.money(output.grandTotal)}`,
        ];
        if (output.record)
          lines.push(
            "",
            `Latest bill: ${output.record.invoiceCode} - ${this.money(output.record.grandTotal)}`,
          );
        return lines.join("\n");
      }
      case "BILL_LIST": {
        const rows = Array.isArray(output.rows) ? output.rows : [];
        if (!rows.length) return `No finalized bills were found for ${label}.`;
        return [
          `Finalized bills for ${label}: ${output.count}`,
          `Total amount: ${this.money(output.grandTotal)}`,
          "",
          ...rows.map(
            (row: any, index: number) =>
              `${index + 1}. ${row.invoiceCode} - ${this.money(row.grandTotal)} - ${row.status}\nCustomer: ${row.customerName}\nFinalized: ${this.dateTime(row.finalizedAt)}`,
          ),
        ].join("\n\n");
      }
      case "BILL_DETAIL": {
        const row = output.record;
        if (!row) return `No matching finalized bill was found for ${label}.`;
        return [
          `${query?.sort?.direction === "ASC" ? "First" : "Latest"} finalized bill`,
          "",
          `Invoice: ${row.invoiceCode}`,
          `Customer: ${row.customerName}`,
          `Total: ${this.money(row.grandTotal)}`,
          `VAT: ${this.money(row.vatAmount)}`,
          `Finalized: ${this.dateTime(row.finalizedAt)}`,
        ].join("\n");
      }
      case "CORRECTED_BILL_QUERY":
        if (query?.operation === "COUNT") {
          return `There are ${this.number(output.count)} corrected bill record${Number(output.count) === 1 ? "" : "s"} for ${label}.`;
        }
        return this.correctedBillSummary(output);
      case "LEDGER_COUNT": {
        const accountType = query?.filters?.accountType
          ? `${String(query.filters.accountType).toLowerCase()} `
          : "";
        return [
          `${accountType.charAt(0).toUpperCase() + accountType.slice(1)}accounts: ${this.number(output.count)}`,
          "",
          `Active: ${this.number(output.activeCount)}`,
          `Archived: ${this.number(output.archivedCount)}`,
          `With non-zero balance: ${this.number(output.nonZeroCount)}`,
        ].join("\n");
      }
      case "LEDGER_LIST": {
        const rows = Array.isArray(output.rows) ? output.rows : [];
        if (!rows.length) return "No matching ledger accounts were found.";
        return [
          `Ledger accounts: ${this.number(output.count)}`,
          "",
          ...rows.map(
            (row: any, index: number) =>
              `${index + 1}. ${row.name} (${row.type}) - ${row.status} - Balance: ${this.money(row.currentBalance)}${row.phone ? ` - ${row.phone}` : ""}`,
          ),
        ].join("\n");
      }
      case "LEDGER_DETAIL": {
        const row = output.record;
        if (!row) return "No matching ledger account was found.";
        return [
          `${row.name} (${row.type})`,
          "",
          `Status: ${row.status}`,
          `Balance: ${this.money(row.currentBalance)}`,
          row.phone ? `Phone: ${row.phone}` : null,
        ]
          .filter(Boolean)
          .join("\n");
      }
      case "FISCAL_SUMMARY": {
        const metric = query?.filters?.metric;
        if (metric === "VAT_COLLECTED") {
          return [
            `VAT collected for ${label}: ${this.money(output.vatAmount)}`,
            "",
            `Finalized fiscal invoices: ${this.number(output.invoiceCount)}`,
            `Taxable sales: ${this.money(output.taxableAmount)}`,
            `Non-taxable sales: ${this.money(output.nonTaxableAmount)}`,
          ].join("\n");
        }
        if (metric === "TAXABLE_SALES") {
          return `Taxable sales for ${label}: ${this.money(output.taxableAmount)} across ${this.number(output.invoiceCount)} finalized fiscal invoices.`;
        }
        if (metric === "NON_TAXABLE_SALES") {
          return `Non-taxable sales for ${label}: ${this.money(output.nonTaxableAmount)} across ${this.number(output.invoiceCount)} finalized fiscal invoices.`;
        }
        if (metric === "FISCAL_INVOICE_COUNT") {
          return `Finalized fiscal invoices for ${label}: ${this.number(output.invoiceCount)}.`;
        }
        return [
          `Fiscal summary for ${label}`,
          "",
          `Finalized invoices: ${this.number(output.invoiceCount)}`,
          `Taxable sales: ${this.money(output.taxableAmount)}`,
          `Non-taxable sales: ${this.money(output.nonTaxableAmount)}`,
          `VAT collected: ${this.money(output.vatAmount)}`,
          `Grand total: ${this.money(output.grandTotal)}`,
        ].join("\n");
      }
      default:
        return "I understood the business query, but the result shape is not yet supported.";
    }
  }

  private dateTime(value: unknown) {
    if (!value) return "Not available";
    const date = new Date(String(value));
    if (Number.isNaN(date.getTime())) return "Not available";
    return date.toLocaleString("en-GB", {
      timeZone: "Asia/Kathmandu",
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  }

  private money(value: unknown) {
    return `Rs. ${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  private number(value: unknown) {
    return Number(value || 0).toLocaleString("en-IN", {
      maximumFractionDigits: 2,
    });
  }

  private percent(value: number) {
    if (!Number.isFinite(value)) return "0%";
    const sign = value > 0 ? "+" : "";
    return `${sign}${value.toFixed(1)}%`;
  }

  private salesSummary(summary: any) {
    if (!summary?.invoiceCount)
      return `I could not find finalized sales records for ${summary?.label || "that period"}.`;
    return [
      `Finalized sales for ${summary.label}: ${this.money(summary.grandTotal)}`,
      "",
      `Bills: ${summary.invoiceCount}`,
      `Items sold: ${summary.itemCount}`,
      `Discount: ${this.money(summary.discountAmount)}`,
      `VAT: ${this.money(summary.vatAmount)}`,
    ].join("\n");
  }

  private topSelling(summary: any) {
    const items = Array.isArray(summary?.topItems) ? summary.topItems : [];
    if (!items.length)
      return `I could not find item sales records for ${summary?.label || "that period"}.`;
    return [
      `Top selling items for ${summary?.label || "that period"}:`,
      "",
      ...items
        .slice(0, 10)
        .map(
          (item: any, index: number) =>
            `${index + 1}. ${item.name} - ${item.quantity} qty - ${this.money(item.amount)}`,
        ),
    ].join("\n");
  }

  private billSummary(summary: any) {
    const count = Number(summary?.count || 0);
    if (!count)
      return `No finalized bills were found for ${summary?.label || "that period"}.`;
    const lines = [
      `Bill summary for ${summary.label}:`,
      "",
      `Total bills: ${count}`,
      `Total finalized bill amount: ${this.money(summary.grandTotal)}`,
    ];
    const rows = Array.isArray(summary?.rows) ? summary.rows : [];
    if (summary?.wantsList || count <= 8) {
      lines.push(
        "",
        count > rows.length ? `Showing latest ${rows.length} bills:` : "Bills:",
      );
      lines.push(
        ...rows.map(
          (bill: any, index: number) =>
            `${index + 1}. ${bill.invoiceCode} - ${this.money(bill.grandTotal)} - ${bill.status}\nCustomer: ${bill.customerName}`,
        ),
      );
      if (count > rows.length)
        lines.push(
          "",
          'Use a date filter like "20 June bills" to narrow the full list.',
        );
    }
    return lines.join("\n");
  }

  private correctedBillSummary(summary: any) {
    const total = Number(summary?.totalCorrections || 0);
    if (!total)
      return `No corrected bills, credit notes, or sales returns were found for ${summary?.label || "that period"}.`;
    const lines = [
      `Corrected bills summary for ${summary.label}:`,
      "",
      `Total corrections: ${total}`,
      `Credit notes: ${summary.creditNoteCount || 0}`,
      `Sales returns: ${summary.salesReturnCount || 0}`,
      `Credit note value: ${this.money(summary.creditNoteValue)}`,
      `Sales return value: ${this.money(summary.salesReturnValue)}`,
    ];
    const rows = Array.isArray(summary?.rows) ? summary.rows : [];
    if (rows.length) {
      lines.push("", "Latest corrections:");
      lines.push(
        ...rows.map(
          (row: any, index: number) =>
            `${index + 1}. ${row.type} ${row.code || ""} - ${this.money(row.grandTotal)} - ${row.status}\nSource invoice: ${row.sourceInvoiceCode || "Not linked"}\nCustomer: ${row.customerName}`,
        ),
      );
    }
    return lines.join("\n");
  }

  private businessReasoning(summary: any) {
    const trend = summary?.trend || {};
    const today = Number(trend.todayTotal || 0);
    const yesterday = Number(trend.yesterdayTotal || 0);
    const week = Number(trend.thisWeekTotal || 0);
    const previousWeek = Number(trend.previousWeekTotal || 0);
    const todayPct =
      yesterday > 0 ? ((today - yesterday) / yesterday) * 100 : 0;
    const weekPct =
      previousWeek > 0 ? ((week - previousWeek) / previousWeek) * 100 : 0;
    const rec = summary?.recommendation;
    const lowStock = Array.isArray(summary?.lowStock) ? summary.lowStock : [];

    if (summary?.questionType === "promotion") {
      const lines = ["Promotion suggestion for tomorrow:", ""];
      if (rec) {
        lines.push(
          `Promote: ${rec.name}`,
          `Reason: It is among the strongest selling items this month (${rec.quantity} qty, ${this.money(rec.amount)}).`,
        );
      } else {
        lines.push(
          "I could not find enough finalized item-sales data to confidently choose one item.",
        );
      }
      if (lowStock.length)
        lines.push(
          "",
          `Before promoting, check stock risk. Low-stock items right now: ${lowStock
            .slice(0, 5)
            .map((item: any) => item.name)
            .join(", ")}.`,
        );
      lines.push(
        "",
        "Best action: promote a high-selling item that is not low-stock, with a simple combo or limited-time offer.",
      );
      return lines.join("\n");
    }

    const lines = [
      summary?.questionType === "sales_down"
        ? "Sales trend check:"
        : "Sales improvement suggestions:",
      "",
    ];
    lines.push(`Today: ${this.money(today)}`);
    lines.push(
      yesterday > 0
        ? `Yesterday: ${this.money(yesterday)} (${this.percent(todayPct)} vs yesterday)`
        : `Yesterday: ${this.money(yesterday)} (percentage comparison unavailable because the baseline is zero)`,
    );
    lines.push(`This week: ${this.money(week)}`);
    lines.push(
      previousWeek > 0
        ? `Previous week: ${this.money(previousWeek)} (${this.percent(weekPct)} vs previous week)`
        : `Previous week: ${this.money(previousWeek)} (percentage comparison unavailable because the baseline is zero)`,
    );

    lines.push("", "Possible reasons to check:");
    if (today < yesterday)
      lines.push(
        "1. Today sales are lower than yesterday, so check table occupancy, timing, and staff/order delays.",
      );
    else
      lines.push(
        "1. Today is not lower than yesterday from finalized invoices, but keep checking hourly sales and open bills.",
      );
    if (week < previousWeek)
      lines.push(
        "2. This week is lower than previous week, so compare item demand and promotions.",
      );
    else
      lines.push(
        "2. This week is not lower than previous week from finalized invoices.",
      );
    if (lowStock.length)
      lines.push(
        `3. Low stock may be affecting sales: ${lowStock
          .slice(0, 5)
          .map((item: any) => item.name)
          .join(", ")}.`,
      );
    else
      lines.push(
        "3. No major low-stock blocker was found in the checked low-stock list.",
      );

    lines.push("", "What to do next:");
    lines.push("- Promote the best-selling available item or combo.");
    lines.push(
      "- Push slow hours with a small offer instead of discounting all day.",
    );
    lines.push("- Check if billed/open tables are stuck before final billing.");
    lines.push("- Keep low-stock items refilled before peak time.");
    return lines.join("\n");
  }

  private lowStock(items: any[]) {
    if (!Array.isArray(items) || !items.length)
      return "No low-stock items were found right now.";
    return [
      "Low-stock items:",
      "",
      ...items.map(
        (item: any, index: number) =>
          `${index + 1}. ${item.name} (${item.section}) - available ${item.availableStock} ${item.unit}, low limit ${item.lowStockLimit} ${item.unit}`,
      ),
    ].join("\n");
  }

  private cashSummary(summary: any) {
    return [
      `Cash summary for ${summary?.label || "today"}:`,
      "",
      `Cash collected from payments: ${this.money(summary?.cashPaymentTotal)}`,
      `Total payment collections: ${this.money(summary?.totalPaymentCollected)}`,
      `Cash in: ${this.money(summary?.cashIn)}`,
      `Cash out: ${this.money(summary?.cashOut)}`,
      `Expected cash: ${this.money(summary?.expectedCash)}`,
      `Counted cash: ${this.money(summary?.countedCash)}`,
      `Difference: ${this.money(summary?.difference)}`,
    ].join("\n");
  }

  private billSearch(rows: any[]) {
    if (!Array.isArray(rows) || !rows.length)
      return "I could not find matching bills for that search.";
    return [
      "Matching bills:",
      "",
      ...rows
        .slice(0, 8)
        .map(
          (bill: any, index: number) =>
            `${index + 1}. ${bill.invoiceCode || bill.invoiceNumber || "Invoice"} - ${this.money(bill.grandTotal)} - ${bill.status}\nCustomer: ${bill.customerName || "Walk-in / not saved"}`,
        ),
    ].join("\n\n");
  }

  private staffActivity(activity: any) {
    if (!activity?.totalLogs)
      return `No audit activity was found for ${activity?.label || "that period"}.`;
    return [
      `Staff/audit activity for ${activity.label}:`,
      "",
      `Total logs: ${activity.totalLogs}`,
    ].join("\n");
  }

  private tableStatus(summary: any) {
    if (summary?.tableToken) {
      const table = Array.isArray(summary.matched) ? summary.matched[0] : null;
      if (!table) return `I could not find table ${summary.tableToken}.`;
      return [
        `Table ${table.name}`,
        `Status: ${table.status}`,
        `Area: ${table.areaName}`,
        `Seats: ${table.seats}`,
        table.activeOrder
          ? `Active order: #${table.activeOrder.orderNumber} (${table.activeOrder.status})`
          : "Active order: None found",
      ].join("\n");
    }
    return [
      "Live table status:",
      "",
      `Total tables: ${summary?.total || 0}`,
      `Free: ${summary?.free || 0}`,
      `Occupied: ${summary?.occupied || 0}`,
      `Billed: ${summary?.billed || 0}`,
      `Reserved: ${summary?.reserved || 0}`,
    ].join("\n");
  }

  private tableDetail(summary: any) {
    if (!summary?.found)
      return summary?.tableToken
        ? `I could not find table ${summary.tableToken}.`
        : "Please mention the table name, for example T-5 or A-1.";
    const table = summary.table;
    const status = String(table.status || "").toUpperCase();
    const total = Number(table.activeOrder?.total || 0);
    const shouldShowOrder =
      table.activeOrder && !(status === "FREE" && total <= 0);
    return [
      `Table ${table.name}`,
      `Status: ${table.status}`,
      `Area: ${table.areaName}`,
      `Seats: ${table.seats}`,
      `Capacity: ${table.capacity}`,
      `Shape: ${table.shape}`,
      shouldShowOrder
        ? `Current order: ${table.activeOrder.code} (${table.activeOrder.status}) - ${this.money(table.activeOrder.total)}`
        : "Current order: None found",
    ].join("\n");
  }

  private tableBill(summary: any) {
    if (!summary?.found)
      return summary?.tableToken
        ? `I could not find table ${summary.tableToken}.`
        : "Please mention the table name, for example T-1 bill or A-1 bill.";
    if (!summary.order)
      return [
        `Table ${summary.tableName}`,
        `Area: ${summary.areaName}`,
        `Status: ${summary.tableStatus}`,
        "Current bill: No active bill/order found for this table.",
      ].join("\n");
    const order = summary.order;
    const items =
      Array.isArray(order.items) && order.items.length
        ? order.items.map(
            (item: any, index: number) =>
              `${index + 1}. ${item.name} x ${item.quantity} - ${this.money(item.total)}${item.status ? ` (${item.status})` : ""}`,
          )
        : ["No order items found."];
    return [
      `Table ${summary.tableName} bill`,
      `Area: ${summary.areaName}`,
      `Order: ${order.code}`,
      `Status: ${order.status}`,
      `Customer: ${order.customerName}`,
      order.invoiceCode
        ? `Invoice: ${order.invoiceCode} (${order.invoiceStatus})`
        : "Invoice: Not finalized yet",
      "",
      "Items:",
      ...items,
      "",
      `Current total: ${this.money(order.total)}`,
    ].join("\n");
  }

  private orderSummary(summary: any) {
    const scope = summary?.scope || "orders";
    const lines = [
      `${scope.charAt(0).toUpperCase() + scope.slice(1)} order summary:`,
      "",
    ];
    lines.push(`Total orders: ${summary?.totalCount || 0}`);
    lines.push(`Active/running orders: ${summary?.activeCount || 0}`);
    lines.push(`Created today: ${summary?.todayCount || 0}`);
    const recent = Array.isArray(summary?.recent) ? summary.recent : [];
    if (recent.length) {
      lines.push("", "Latest orders:");
      lines.push(
        ...recent
          .slice(0, 8)
          .map(
            (order: any, index: number) =>
              `${index + 1}. ${order.code} - ${order.status} - ${order.tableName}${order.invoiceCode ? ` - Invoice ${order.invoiceCode}` : ""}`,
          ),
      );
    }
    if (summary?.note) lines.push("", summary.note);
    return lines.join("\n");
  }

  private orderLookup(summary: any) {
    const orders = Array.isArray(summary?.orders) ? summary.orders : [];
    if (!orders.length)
      return summary?.tableToken
        ? `No running orders found for table ${summary.tableToken}.`
        : "No pending/running orders were found.";
    return [
      summary.tableToken
        ? `Running orders for ${summary.tableToken}:`
        : "Pending/running orders:",
      "",
      ...orders
        .slice(0, 10)
        .map(
          (order: any, index: number) =>
            `${index + 1}. ${order.code} - ${order.status} - ${this.money(order.total)}\nTable: ${order.tableName}\nArea: ${order.areaName}`,
        ),
    ].join("\n\n");
  }

  private floorArea(summary: any, message: string) {
    const areas = Array.isArray(summary?.areas) ? summary.areas : [];
    if (!areas.length)
      return summary?.areaName
        ? `I could not find area matching "${summary.areaName}".`
        : "No floor areas were found.";
    const wantsList =
      /\b(list|show names|show tables|all tables|table names)\b/i.test(message);
    const wantsFree = /\bfree|available\b/i.test(message);
    if (summary.areaName && areas.length === 1) {
      const area = areas[0];
      const headline = wantsFree
        ? `${area.name} has ${area.free} free tables.`
        : `${area.name} area summary`;
      const lines = [
        headline,
        "",
        `Total tables: ${area.tableCount}`,
        `Free: ${area.free}`,
        `Occupied: ${area.occupied}`,
        `Billed: ${area.billed}`,
        `Reserved: ${area.reserved}`,
        `Total seats: ${area.seats}`,
      ];
      if (wantsList) {
        const tables = (area.tables || []).filter(
          (table: any) =>
            !wantsFree || String(table.status).toUpperCase() === "FREE",
        );
        lines.push(
          "",
          wantsFree ? "Free tables:" : "Tables:",
          ...tables.map(
            (table: any) =>
              `- ${table.name}: ${table.status}, ${table.seats} seats`,
          ),
        );
      } else {
        lines.push(
          "",
          `Say "list ${wantsFree ? "free " : ""}tables in ${area.name}" to see table names.`,
        );
      }
      return lines.join("\n");
    }
    return [
      "Floor areas summary:",
      "",
      `Total areas: ${summary.totalAreas}`,
      `Total tables: ${summary.totalTables}`,
      "",
      ...areas.map(
        (area: any, index: number) =>
          `${index + 1}. ${area.name} - ${area.tableCount} tables, ${area.seats} seats`,
      ),
    ].join("\n");
  }

  private tableFilter(summary: any, message: string) {
    const statusLabel = summary?.status
      ? String(summary.status).toLowerCase()
      : "matching";
    const areaText = summary?.areaName ? ` in ${summary.areaName}` : "";
    const count = Number(summary?.count || 0);
    const wantsList =
      /\b(list|name|names|show|which|all|tables that are|billed tables|occupied tables|reserved tables|free tables)\b/i.test(
        message,
      );
    const lines = [
      `There ${count === 1 ? "is" : "are"} ${count} ${statusLabel} table${count === 1 ? "" : "s"}${areaText}.`,
    ];
    const tables = Array.isArray(summary?.tables) ? summary.tables : [];
    if (wantsList || count <= 12) {
      lines.push(
        "",
        `${statusLabel.charAt(0).toUpperCase() + statusLabel.slice(1)} tables:`,
        ...(tables.length
          ? tables.map(
              (table: any, index: number) =>
                `${index + 1}. ${table.name} - ${table.areaName}, ${table.seats} seats`,
            )
          : ["No matching tables found."]),
      );
    } else {
      lines.push("", `Say "list ${statusLabel} tables" to see names.`);
    }
    return lines.join("\n");
  }

  private areaComparison(summary: any) {
    const metricLabels: Record<string, string> = {
      tableCount: "tables",
      seats: "seats",
      free: "free tables",
      occupied: "occupied tables",
      billed: "billed tables",
      reserved: "reserved tables",
    };
    const metric = String(summary?.metric || "tableCount");
    const label = metricLabels[metric] || metric;
    const winner = summary?.winner;
    const areas = Array.isArray(summary?.areas) ? summary.areas : [];
    if (!winner)
      return "I could not compare areas because no floor areas were found.";
    return [
      `${winner.name} has the most ${label}.`,
      "",
      ...areas
        .slice(0, 10)
        .map(
          (area: any, index: number) =>
            `${index + 1}. ${area.name} - ${area[metric]} ${label}`,
        ),
    ].join("\n");
  }

  private menuSummary(summary: any) {
    return [
      "Menu summary:",
      "",
      `Total items: ${summary?.totalItems || 0}`,
      `Available: ${summary?.availableItems || 0}`,
      `Unavailable: ${summary?.unavailableItems || 0}`,
      `Visible in POS: ${summary?.visibleInPos || 0}`,
      `Hidden from POS: ${summary?.hiddenFromPos || 0}`,
      "",
      `Categories: ${summary?.totalCategories || 0} (${summary?.activeCategories || 0} active)`,
      `Departments: ${summary?.totalDepartments || 0} (${summary?.activeDepartments || 0} active)`,
    ].join("\n");
  }

  private menuCategory(summary: any) {
    const rows = Array.isArray(summary?.categoryBreakdown)
      ? summary.categoryBreakdown
      : [];
    if (!rows.length) return "No menu categories found.";
    return [
      "Menu categories:",
      "",
      ...rows
        .slice(0, 20)
        .map(
          (category: any, index: number) =>
            `${index + 1}. ${category.name} - ${category.itemCount} items${category.isActive ? "" : " (inactive)"}`,
        ),
    ].join("\n");
  }

  private inventoryItem(summary: any) {
    if (summary?.ambiguous && Array.isArray(summary?.candidates)) {
      return [
        `I found more than one inventory item matching ${summary?.itemName || "that name"}:`,
        "",
        ...summary.candidates
          .slice(0, 8)
          .map((name: string, index: number) => `${index + 1}. ${name}`),
        "",
        "Please mention the exact item name.",
      ].join("\n");
    }
    if (!summary?.found)
      return `I could not find inventory item ${summary?.itemName || ""}.`;
    const item = summary.item;
    const status =
      Number(item.currentStock) <= Number(item.lowStockLimit)
        ? "Low stock"
        : "Stock looks above low limit";
    return [
      `${item.name} stock`,
      "",
      `Status: ${status}`,
      `Available: ${this.number(item.currentStock)} ${item.unit}`,
      `Low limit: ${this.number(item.lowStockLimit)} ${item.unit}`,
      `Section: ${item.section}`,
      item.categoryName ? `Category: ${item.categoryName}` : null,
      item.locationName ? `Location: ${item.locationName}` : null,
    ]
      .filter(Boolean)
      .join("\n");
  }

  private inventorySummary(summary: any, message: string) {
    const wantsList = /\b(list|show all|all available|all stock)\b/i.test(
      message,
    );
    const lines = [
      "Inventory summary:",
      "",
      `Total items: ${summary?.totalItems || 0}`,
      `Active items: ${summary?.activeItems || 0}`,
      `Low-stock items: ${summary?.lowStockItems || 0}`,
      `Zero-stock items: ${summary?.zeroStockItems || 0}`,
    ];
    if (wantsList && Array.isArray(summary?.topItems))
      lines.push(
        "",
        "First items:",
        ...summary.topItems
          .slice(0, 20)
          .map(
            (item: any, index: number) =>
              `${index + 1}. ${item.name} - ${this.number(item.currentStock)} ${item.unit}`,
          ),
      );
    else
      lines.push(
        "",
        'Say "show all stock" to list the first items, or ask for a specific item like "chicken stock".',
      );
    return lines.join("\n");
  }

  private inventoryRestock(summary: any) {
    if (!summary?.found)
      return `I could not find that inventory item to calculate a stock suggestion.`;
    const item = summary.item;
    const unit = item.unit || "";
    const current = Number(summary.currentStock || 0);
    const lowLimit = Number(summary.lowStockLimit || 0);
    const minimum = Number(summary.minimumToLowLimit || 0);
    const suggested = Number(summary.suggestedAdd || 0);
    const lines = [
      `${item.name} restock guidance`,
      "",
      `Current stock: ${this.number(current)} ${unit}`,
      `Low-stock limit: ${this.number(lowLimit)} ${unit}`,
    ];
    if (minimum > 0)
      lines.push(`Minimum to reach low limit: ${this.number(minimum)} ${unit}`);
    else lines.push("Current stock is already above the low-stock limit.");
    lines.push(
      `Safer suggested add: ${this.number(suggested)} ${unit}`,
      "",
      "This is guidance only. Confirm demand, pending KOT/BOT reservations, supplier pack size, and expiry risk before purchasing.",
    );
    return lines.join("\n");
  }

  private ledgerSummary(summary: any) {
    const title = summary?.typeFilter
      ? `${summary.typeFilter} ledger account summary:`
      : "Ledger account summary:";
    const lines = [
      title,
      "",
      `Total accounts: ${summary?.totalAccounts || 0}`,
      `Active: ${summary?.activeAccounts || 0}`,
      `Blocked: ${summary?.blockedAccounts || 0}`,
      `Archived: ${summary?.archivedAccounts || 0}`,
      `Accounts with non-zero balance: ${summary?.nonZeroBalanceAccounts || 0}`,
    ];
    const accounts = Array.isArray(summary?.accounts) ? summary.accounts : [];
    if (summary?.wantsList) {
      lines.push(
        "",
        accounts.length ? "Accounts:" : "No ledger accounts found.",
      );
      lines.push(
        ...accounts
          .slice(0, 30)
          .map(
            (account: any, index: number) =>
              `${index + 1}. ${account.name} (${account.type}) - ${account.status} - Balance: ${this.money(account.currentBalance)}${account.phone ? ` - ${account.phone}` : ""}`,
          ),
      );
      if ((summary?.totalAccounts || 0) > accounts.length)
        lines.push(
          "",
          `Showing first ${accounts.length} accounts. Use account type like "customer ledger accounts" to narrow the list.`,
        );
    } else {
      lines.push(
        "",
        'Say "show all ledger accounts" to list accounts, or ask "who has highest credit" for due/credit accounts.',
      );
    }
    return lines.join("\n");
  }

  private ledgerDueSummary(summary: any) {
    const accounts = Array.isArray(summary?.accounts) ? summary.accounts : [];
    const type = summary?.typeFilter ? `${summary.typeFilter} ` : "";
    if (!accounts.length)
      return `No ${type.toLowerCase()}ledger accounts with remaining non-zero balance were found.`;
    if (summary?.highestOnly) {
      const account = accounts[0];
      return [
        `Highest ${type.toLowerCase()}credit / remaining balance account:`,
        "",
        `${account.name} (${account.type})`,
        `Balance: ${this.money(account.currentBalance)}`,
        account.phone ? `Phone: ${account.phone}` : null,
        "",
        "Note: Balance direction depends on your ledger/accounting rule. Review the account before collection or payment.",
      ]
        .filter(Boolean)
        .join("\n");
    }
    return [
      `${type}ledger accounts with remaining balance: ${summary.count}`,
      "",
      ...accounts
        .slice(0, 12)
        .map(
          (account: any, index: number) =>
            `${index + 1}. ${account.name} (${account.type}) - Balance: ${this.money(account.currentBalance)}${account.phone ? ` - ${account.phone}` : ""}`,
        ),
      "",
      "Note: Balance direction depends on your ledger/accounting rule. Review these accounts before collection or payment.",
    ].join("\n");
  }

  private paymentStatus(summary: any) {
    if (!summary?.found)
      return summary?.tableToken
        ? `I could not find payment status for ${summary.tableToken}.`
        : "Please mention the table or ask after checking a bill first.";
    if (!summary.order)
      return `Table ${summary.tableName} has no active order/bill to check payment for.`;
    const lines = [
      `Payment status for ${summary.tableName}`,
      "",
      `Order: #${summary.order.orderNumber}`,
      `Order status: ${summary.order.status}`,
      summary.order.invoiceCode
        ? `Invoice: ${summary.order.invoiceCode} (${summary.order.invoiceStatus})`
        : "Invoice: Not finalized yet",
    ];
    if (!summary.order.invoiceCode) {
      lines.push(
        "",
        "This bill is not finalized yet, so final payment status may not be available.",
      );
      return lines.join("\n");
    }
    const fiscalTotal =
      summary.order.fiscalTotal ?? summary.order.grandTotal ?? 0;
    const customerPayable =
      summary.order.customerPayable ?? summary.order.grandTotal ?? 0;
    const customerRelief = summary.order.customerRelief ?? 0;

    lines.push(
      `Fiscal total: ${this.money(fiscalTotal)}`,
      ...(customerRelief > 0
        ? [`NC / Complimentary relief: -${this.money(customerRelief)}`]
        : []),
      `Customer payable: ${this.money(customerPayable)}`,
      `Collected / received: ${this.money(summary.collectedTotal ?? summary.paidTotal ?? 0)}`,
      ...(Number(summary.creditTotal ?? 0) > 0
        ? [`Credit placed on account: ${this.money(summary.creditTotal)}`]
        : []),
      ...(Number(summary.creditCollectedTotal ?? 0) > 0
        ? [`Credit collected later: ${this.money(summary.creditCollectedTotal)}`]
        : []),
      `POS settlement covered: ${this.money(summary.settlementCoveredTotal ?? summary.paidTotal ?? 0)}`,
      `POS settlement balance: ${this.money(summary.balance)}`,
      `Payment records: ${summary.paymentCount}`,
    );
    if (summary.balance === 0 && Number(summary.creditTotal ?? 0) > 0)
      lines.push(
        "",
        "Status: POS bill settled with a credit component. The ledger is authoritative for the current receivable balance.",
      );
    else if (
      summary.balance === 0 &&
      Number(summary.collectedTotal ?? summary.paidTotal ?? 0) > 0
    )
      lines.push("", "Status: Paid / POS bill settled");
    else if (Number(summary.settlementCoveredTotal ?? 0) > 0)
      lines.push("", "Status: Partially covered / POS settlement balance remains");
    else lines.push("", "Status: No linked settlement record found");
    return lines.join("\n");
  }
}
