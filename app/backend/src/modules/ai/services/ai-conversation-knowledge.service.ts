import { Injectable } from "@nestjs/common";
import type { SoftzenoAiUser } from "./ai-permission.service";
import type {
  AiResolvedEntities,
  AiRuntimePlan,
  AiRuntimeState,
} from "./ai-runtime-types";

@Injectable()
export class AiConversationKnowledgeService {
  private normalize(message: string) {
    return String(message || "")
      .toLowerCase()
      .replace(/[?.!,]+/g, " ")
      .replace(/[^a-z0-9\s'/-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  role(user: SoftzenoAiUser) {
    return String(user.role || "USER").toUpperCase();
  }

  tryCriticalAnswer(
    message: string,
    user: SoftzenoAiUser,
    pageContext: string | undefined,
    state: AiRuntimeState,
  ): AiRuntimePlan | null {
    const text = this.normalize(message);
    const role = this.role(user);

    if (
      /\b(am i admin|am i an admin|what is my role|who am i|my permission|my permissions|my access)\b/.test(
        text,
      )
    ) {
      const isAdminLike = [
        "SUPER_ADMIN",
        "SUPPORT_ADMIN",
        "SALES_ADMIN",
      ].includes(role);
      const isOwner = role === "OWNER";
      const answer = [
        `You are signed in as ${role}.`,
        "",
        isAdminLike
          ? "This is an admin-level role."
          : isOwner
            ? "You are not labeled as system admin, but OWNER is the highest business-level role inside a restaurant account."
            : "This is not an admin-level role.",
        "",
        "I will only show AI answers and tools allowed for your role.",
      ].join("\n");
      return this.direct(answer, "role-awareness", {
        lastConversationTopic: "role",
        lastIntent: "role_awareness",
        pendingClarification: null,
      });
    }

    if (
      /\b(stop teaching|stop lesson|exit lesson|finish lesson)\b/.test(text)
    ) {
      return this.direct(
        "Okay. I stopped the Softzeno lesson mode. Ask me anything about POS, billing, stock, reports, or settings.",
        "teaching-stop",
        {
          teachingTopic: null,
          teachingStep: null,
          lastConversationTopic: "teaching",
          pendingClarification: null,
        },
      );
    }

    if (
      /\b(teach me softzeno|teach softzeno|learn softzeno|start softzeno lesson|softzeno training|train me on softzeno)\b/.test(
        text,
      )
    ) {
      return this.teachingPlan(1);
    }

    if (
      /^(next|continue|go on|next lesson|explain more|more)$/i.test(text) &&
      state.teachingTopic === "softzeno"
    ) {
      const nextStep = Math.min(Number(state.teachingStep || 1) + 1, 6);
      return this.teachingPlan(nextStep);
    }

    // High-priority explanation/how-to/product questions must never fall through to bill/search/sales tools.
    const criticalTopic = this.detectTopic(text, {} as AiResolvedEntities);
    if (
      criticalTopic &&
      (this.isHowToOrDefinition(text) ||
        this.isStandaloneModuleQuestion(text, criticalTopic))
    ) {
      return this.direct(
        this.topicAnswer(criticalTopic, role),
        `knowledge-${criticalTopic}`,
        {
          lastConversationTopic: criticalTopic,
          lastModule: this.moduleFromTopic(criticalTopic),
          lastIntent: `knowledge_${criticalTopic}`,
          pendingClarification: null,
        },
      );
    }

    return null;
  }

  tryFallbackAnswer(
    message: string,
    user: SoftzenoAiUser,
    pageContext: string | undefined,
    state: AiRuntimeState,
    entities: AiResolvedEntities,
  ): AiRuntimePlan | null {
    const text = this.normalize(message);
    const topic = this.detectTopic(text, entities);
    const role = this.role(user);

    if (
      /\b(how are you|are you doing well|are you well|are you fine|are you okay|how you doing|whats up|what's up|sup)\b/.test(
        text,
      )
    ) {
      return this.direct(
        [
          "I am working well and ready to help with Softzeno.",
          "",
          "You can ask me to explain a page, guide a workflow, or check permitted business information through backend tools.",
        ].join("\n"),
        "conversation-wellbeing",
        { lastConversationTopic: "smalltalk", pendingClarification: null },
      );
    }

    if (
      /\b(what are you doing|what do you do|what can you do|how can you help|what can you help me with|can you help me|help me)\b/.test(
        text,
      )
    ) {
      return this.direct(
        this.capabilityAnswer(role),
        "conversation-capability",
        { lastConversationTopic: "capability", pendingClarification: null },
      );
    }

    if (/\b(where are you from|who made you|are you human)\b/.test(text)) {
      return this.direct(
        [
          "I am Softzeno AI Agent, built into the Softzeno software workspace.",
          "",
          "I am not a human staff member. I help users understand Softzeno and safely read permitted backend information.",
        ].join("\n"),
        "conversation-origin",
        { lastConversationTopic: "identity", pendingClarification: null },
      );
    }

    if (topic && !this.looksLikeBusinessMetricQuestion(text)) {
      return this.direct(this.topicAnswer(topic, role), `knowledge-${topic}`, {
        lastConversationTopic: topic,
        lastModule: this.moduleFromTopic(topic),
        lastIntent: `knowledge_${topic}`,
        pendingClarification: null,
      });
    }

    return null;
  }

  buildSafeProviderKnowledge(
    message: string,
    user: SoftzenoAiUser,
    pageContext: string | undefined,
    state: AiRuntimeState,
    entities: AiResolvedEntities,
  ) {
    const text = this.normalize(message);
    const topic =
      this.detectTopic(text, entities) ||
      state.lastConversationTopic ||
      "general";
    return [
      "Softzeno agent training layer v6.2.",
      "",
      "Security rules:",
      "- Do not invent or request live business data.",
      "- Do not claim to perform protected actions.",
      "- For invoices, VAT, PAN, IRD/fiscal, cash drawer, stock, users, roles, permissions, and payments, only explain or guide. The backend tools handle real records locally.",
      "- Answer conversation and product questions directly when possible.",
      "- Ask only one focused follow-up if the user is unclear.",
      "",
      "Core Softzeno knowledge:",
      this.shortKnowledge(topic),
    ].join("\n");
  }

  private isHowToOrDefinition(text: string) {
    return /\b(what is|what are|meaning|define|explain|tell me about|teach me|learn|how to|how do i|how can i|what can we do|what can i do|guide me|steps|process|use|create|make|setup|set up|print)\b/.test(
      text,
    );
  }

  private isStandaloneModuleQuestion(text: string, topic: string) {
    const compactTopics = [
      "bill_archive",
      "ird_fiscal",
      "pos",
      "payments",
      "reports",
      "settings",
      "operations",
      "safety",
    ];
    return (
      compactTopics.includes(topic) &&
      text.split(" ").length <= 8 &&
      !this.looksLikeBusinessMetricQuestion(text)
    );
  }

  private looksLikeBusinessMetricQuestion(text: string) {
    return /\b(top selling|best selling|most selling|most sold|most ordered|highest selling|fast moving|sold most|sale|sales|revenue|collection|cash summary|payment summary|low stock|available stock|remaining stock|how many|count|number of|list|show|find|search)\b/.test(
      text,
    );
  }

  private detectTopic(text: string, entities: AiResolvedEntities) {
    if (/\b(safe|security|secure|privacy|read only|read-only)\b/.test(text))
      return "safety";
    if (
      /\b(take order|take orders|taking order|taking orders|create order|create orders|new order|place order|place orders|order taking|start order|add order|add orders)\b/.test(
        text,
      )
    )
      return "order_taking";
    if (
      /\b(provisional bill|provisional invoice|temporary bill|estimate bill)\b/.test(
        text,
      )
    )
      return "provisional_bill";
    if (
      /\b(final billing|final bill|settle bill|complete bill|finalize bill|finalise bill)\b/.test(
        text,
      )
    )
      return "final_billing";
    if (
      /\b(bill archive|old bill archive|reprint archive)\b/.test(text) ||
      entities.moduleKey === "bill-archive"
    )
      return "bill_archive";
    if (/\b(invoice|tax invoice)\b/.test(text)) return "invoice";
    if (
      /\b(pos|point of sale|pos page)\b/.test(text) ||
      entities.moduleKey === "pos"
    )
      return "pos";
    if (/\b(kot|kitchen order)\b/.test(text)) return "kot";
    if (/\b(bot|bar order)\b/.test(text)) return "bot";
    if (
      /\b(staff ledger|ledger account|create ledger|ledger)\b/.test(text) ||
      entities.moduleKey === "ledger"
    )
      return text.includes("staff") ? "staff_ledger_account" : "ledger_account";
    if (/\b(business data|live data|permitted data)\b/.test(text))
      return "business_data";
    if (
      /\b(ird|fiscal|vat|pan|tax)\b/.test(text) ||
      entities.moduleKey === "ird"
    )
      return "ird_fiscal";
    if (/\b(cash drawer|cash session|cash in|cash out)\b/.test(text))
      return "cash_drawer";
    if (
      /\b(inventory|stock)\b/.test(text) ||
      entities.moduleKey === "inventory"
    )
      return "inventory";
    if (
      /\b(menu|mneu|items|category|categories)\b/.test(text) ||
      entities.moduleKey === "menu"
    )
      return "menu";
    if (
      /\b(payment|payments|qr|card|credit)\b/.test(text) ||
      entities.moduleKey === "payments"
    )
      return "payments";
    if (
      /\b(report|reports|sales report)\b/.test(text) ||
      entities.moduleKey === "reports"
    )
      return "reports";
    if (
      /\b(setting|settings|business profile|printer|user|role|permission)\b/.test(
        text,
      ) ||
      entities.moduleKey === "settings"
    )
      return "settings";
    if (
      /\b(operation|operations|day close|business day|day in|day out)\b/.test(
        text,
      ) ||
      entities.moduleKey === "operations"
    )
      return "operations";
    if (
      /\b(softzeno|software|system|platform|restaurant management|rms|hms)\b/.test(
        text,
      )
    )
      return "softzeno";
    return null;
  }

  private topicAnswer(topic: string, role: string) {
    switch (topic) {
      case "order_taking":
        return [
          "To take an order in Softzeno POS:",
          "",
          "1. Open the POS page.",
          "2. Choose the correct service flow: table/dine-in or take-away.",
          "3. Select the table or create a take-away order.",
          "4. Add menu items and quantities.",
          "5. Review the cart before sending.",
          "6. Send KOT/BOT so kitchen/bar can prepare the items.",
          "7. Print a provisional bill if the guest wants to review it.",
          "8. Do final billing only after payment is confirmed.",
          "",
          "Important: Draft items do not reserve stock. KOT/BOT confirms preparation, and final billing locks the invoice record.",
        ].join("\n");
      case "pos":
        return [
          "POS means Point of Sale.",
          "",
          "In Softzeno, the POS page is used to select a table or take-away order, add items, send KOT/BOT, prepare provisional bills, collect payments, and finalize invoices.",
          "",
          "Main POS actions:",
          "1. Select table or take-away order.",
          "2. Add menu items.",
          "3. Send KOT/BOT for preparation.",
          "4. Print provisional bill when the guest wants to review before payment.",
          "5. Do final billing and settle payment.",
          "",
          "The AI can guide the flow, but billing actions must be done from the POS screen by an authorized user.",
        ].join("\n");
      case "provisional_bill":
        return [
          "A provisional bill is a temporary review bill before final invoice settlement.",
          "",
          "Safe flow to print a provisional bill:",
          "1. Open the correct table or take-away order in POS.",
          "2. Confirm all sent KOT/BOT items are correct.",
          "3. Open Billing or Actions.",
          "4. Choose Provisional Bill / Print Provisional Bill.",
          "5. Give it to the guest for review.",
          "",
          "A provisional bill should not finalize tax records. Final invoice is created only during final billing.",
        ].join("\n");
      case "invoice":
        return [
          "An invoice is the finalized legal bill record for a completed order.",
          "",
          "In Softzeno, the invoice should preserve bill number, date/time, items, taxes, discounts, payment status, customer details when provided, and audit history. Once finalized, it should not be casually edited because it affects fiscal and IRD-safe records.",
        ].join("\n");
      case "bill_archive":
        return [
          "Bill Archive is the place to find finalized or historical bills.",
          "",
          "It is used for viewing bill details, checking payment information, and reprinting/copying bills when allowed. Reprints should be logged so the business can track how many times a bill was printed again.",
        ].join("\n");
      case "final_billing":
        return [
          "Final billing means completing the order and creating the final invoice.",
          "",
          "Safe flow:",
          "1. Open the correct table or take-away order in POS.",
          "2. Confirm all KOT/BOT items are correct.",
          "3. Open Billing.",
          "4. Add customer PAN/VAT details if required.",
          "5. Select the payment method or split payment.",
          "6. Confirm final invoice.",
          "7. Print or save the bill.",
          "",
          "After final billing, the record should be locked and protected by backend audit rules.",
        ].join("\n");
      case "ledger_account":
      case "staff_ledger_account":
        return [
          topic === "staff_ledger_account"
            ? "A staff ledger account tracks staff-related payable, receivable, salary, advance, or settlement records."
            : "A ledger account tracks money movement for suppliers, customers, staff, expenses, or internal accounts.",
          "",
          "Safe setup flow:",
          "1. Go to Ledger or Settings, depending on your Softzeno build.",
          "2. Choose Add Ledger Account.",
          "3. Select the correct account type.",
          "4. Enter the name and opening balance only if verified.",
          "5. Save using an authorized role.",
          "",
          "The AI should guide this process, but it should not create or edit ledger accounts directly from chat.",
        ].join("\n");
      case "business_data":
        return [
          "Business data means real records from your Softzeno backend.",
          "",
          "Examples include sales totals, bills, invoices, stock quantities, payments, cash drawer values, ledger balances, staff activity, table orders, VAT/PAN details, and reports.",
          "",
          `Your role is ${role}, so I should only show business data that your role is allowed to access.`,
        ].join("\n");
      case "ird_fiscal":
        return [
          "IRD/Fiscal refers to tax-safe and compliance-sensitive records.",
          "",
          "In Softzeno, this includes invoice numbering, VAT/PAN details, finalized bill records, reprint logs, fiscal reports, and audit trails. The AI can explain these records, but it must not directly change tax or finalized invoice data.",
        ].join("\n");
      case "cash_drawer":
        return "Cash drawer is used to track opening cash, cash in, cash out, payment collections, expected cash, counted cash, and differences. Sensitive cash actions must be completed from the Payments/Cash screen by an authorized user.";
      case "inventory":
        return "Inventory is used to track stock items, units, low-stock limits, availability, stock movements, and kitchen/bar sections. The AI can explain and read permitted stock information, but stock adjustments must be done through authorized screens.";
      case "menu":
        return "Menu is where sellable items, categories, departments, prices, visibility, and KOT/BOT routing are managed. Menu setup controls what appears in POS and where order tickets are sent.";
      case "payments":
        return "Payments covers Cash, E-Wallet, Card, Bank Transfer, Cheque, Credit / Account, mixed payments, receipts and settlement records. Historical Legacy QR records remain readable for audit compatibility. The AI can explain or read permitted payment summaries, but it should not settle, refund, or void payments from chat.";
      case "reports":
        return "Reports help owners and managers review sales, items sold, payments, stock, staff activity, and operational performance. Real report numbers should come only from backend tools.";
      case "settings":
        return "Settings controls business profile, users, roles, permissions, printers, billing preferences, and system setup. Because settings can affect security and compliance, changes must be done by authorized users in the UI.";
      case "operations":
        return [
          "Operations controls the outlet business-day lifecycle.",
          "",
          "Use Day In to select the outlet and terminal, verify the system-resolved business date, count opening cash, and open the business day/cash session.",
          "",
          "Use Day Out only after running the close check, resolving running orders or unsettled receipts, counting closing cash, and recording a reason for any cash variance.",
        ].join("\n");
      case "safety":
        return [
          "Yes, Softzeno is designed to be safe when it is used with proper roles, backend validation, audit logs, and read-and-guide AI behavior.",
          "",
          "Softzeno AI should not directly change protected records from chat. It can explain workflows and read permitted data, but invoices, tax/IRD records, stock adjustments, cash drawer actions, users, roles, permissions, and payment changes must be completed by authorized users through the UI and logged by the backend.",
        ].join("\n");
      case "softzeno":
      default:
        return [
          "Softzeno is a restaurant POS/RMS/HMS platform.",
          "",
          "It helps manage POS orders, KOT/BOT, tables, billing, bill archive, payments, cash drawer, inventory, menu, ledger, operations, reports, settings, and IRD/Fiscal-safe records.",
          "",
          "Tell me what you want to learn first, such as POS, final billing, inventory, payments, or reports.",
        ].join("\n");
    }
  }

  private shortKnowledge(topic: string) {
    const topicAnswer = this.topicAnswer(topic, "the current user role");
    return topicAnswer.length > 1800 ? topicAnswer.slice(0, 1800) : topicAnswer;
  }

  private capabilityAnswer(role: string) {
    return [
      "I can help you use Softzeno and understand restaurant operations inside the system.",
      "",
      "I can help with:",
      "1. Explaining pages such as POS, Menu, Inventory, Payments, Ledger, Reports, Settings, and IRD/Fiscal.",
      "2. Guiding workflows such as KOT/BOT, provisional bill, final billing, bill archive, cash drawer, stock checks, and ledger setup.",
      "3. Reading permitted business information through backend tools when your role allows it.",
      "4. Keeping protected actions safe by guiding you to the correct screen instead of changing records from chat.",
      "",
      `Current role: ${role}.`,
    ].join("\n");
  }

  private teachingPlan(step: number): AiRuntimePlan {
    const lessons = [
      [
        "Softzeno lesson 1: What Softzeno does",
        "",
        "Softzeno manages restaurant operations from order taking to final reporting. The main flow is POS order, KOT/BOT, provisional bill if needed, final billing, payment, inventory impact, reports, and audit-safe records.",
        "",
        'Say "next" for lesson 2: POS and tables.',
      ].join("\n"),
      [
        "Softzeno lesson 2: POS and tables",
        "",
        "POS is where staff select a table or take-away order, add items, send KOT/BOT, print provisional bills, and prepare final billing. Table status helps staff see free, occupied, reserved, and billed tables quickly.",
        "",
        'Say "next" for lesson 3: KOT/BOT.',
      ].join("\n"),
      [
        "Softzeno lesson 3: KOT/BOT",
        "",
        "KOT means Kitchen Order Ticket. BOT means Bar Order Ticket. Sending KOT/BOT confirms items for preparation and keeps kitchen/bar workflow separate.",
        "",
        'Say "next" for lesson 4: final billing and invoices.',
      ].join("\n"),
      [
        "Softzeno lesson 4: final billing and invoices",
        "",
        "Final billing creates the final invoice. It should lock the completed order, preserve item/tax/payment details, and protect fiscal records from casual edits.",
        "",
        'Say "next" for lesson 5: inventory and menu.',
      ].join("\n"),
      [
        "Softzeno lesson 5: inventory and menu",
        "",
        "Menu controls sellable items and KOT/BOT routing. Inventory tracks stock, units, low-stock limits, and stock movement. These should connect cleanly so sales and stock remain reliable.",
        "",
        'Say "next" for lesson 6: reports and safety.',
      ].join("\n"),
      [
        "Softzeno lesson 6: reports and safety",
        "",
        "Reports, ledger, operations, payments, and IRD/Fiscal records help owners control the business. The AI should guide and read permitted information, but protected actions must be completed by authorized users in the UI.",
        "",
        "Lesson complete. Ask me about any Softzeno page or workflow.",
      ].join("\n"),
    ];

    const safeStep = Math.max(1, Math.min(step, lessons.length));
    return this.direct(lessons[safeStep - 1], "teaching-softzeno", {
      teachingTopic: "softzeno",
      teachingStep: safeStep,
      lastConversationTopic: "teaching-softzeno",
      lastIntent: "teach_softzeno",
      pendingClarification: null,
    });
  }

  private moduleFromTopic(topic: string) {
    const map: Record<string, string> = {
      pos: "POS",
      order_taking: "POS",
      provisional_bill: "POS",
      kot: "POS",
      bot: "POS",
      invoice: "Billing",
      bill_archive: "Bill Archive",
      final_billing: "POS",
      ledger_account: "Ledger",
      staff_ledger_account: "Ledger",
      business_data: "Reports",
      ird_fiscal: "IRD/Fiscal",
      cash_drawer: "Payments",
      inventory: "Inventory",
      menu: "Menu",
      payments: "Payments",
      reports: "Reports",
      settings: "Settings",
      operations: "Operations",
      safety: "Security",
      softzeno: "Softzeno",
    };
    return map[topic] || null;
  }

  private direct(
    answer: string,
    reason: string,
    statePatch?: any,
  ): AiRuntimePlan {
    return {
      action: "DIRECT_ANSWER",
      tool: "none",
      mode: "GENERAL",
      reason,
      confidence: 0.94,
      answer,
      statePatch,
    };
  }
}
