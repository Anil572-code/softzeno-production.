import type {
  AiAgentDomain,
  AiAgentSpeechAct,
  AiRuntimeState,
} from "./ai-runtime-types";

export type { AiAgentDomain, AiAgentSpeechAct } from "./ai-runtime-types";

export type AiReferenceSource =
  | "EXPLICIT"
  | "PENDING_CLARIFICATION"
  | "CONVERSATION"
  | "CURRENT_PAGE"
  | "NONE";

export type AiUnderstanding = {
  normalizedText: string;
  speechAct: AiAgentSpeechAct;
  domain: AiAgentDomain;
  confidence: number;
  dateReference: string | null;
  hasDateExpression: boolean;
  wantsList: boolean;
  hasSpecificIdentifier: boolean;
  explicitModuleKey: string | null;
  isFollowUp: boolean;
  isCorrection: boolean;
  isElliptical: boolean;
  hasExplicitDomain: boolean;
  hasExplicitSpeechAct: boolean;
  hasExplicitDateReference: boolean;
  resolvedPendingClarification: boolean;
  referenceSource: AiReferenceSource;
};

export type AiUnderstandingInput = {
  message: string;
  state?: AiRuntimeState;
};

const MODULE_PATTERNS: Array<{
  domain: AiAgentDomain;
  key: string;
  pattern: RegExp;
}> = [
  {
    domain: "POS",
    key: "pos",
    pattern: /\b(pos|point of sale|billing screen|pos page)\b/,
  },
  {
    domain: "ORDERS",
    key: "orders",
    pattern: /\b(order page|orders page|open orders page|kot|bot)\b/,
  },
  {
    domain: "INVENTORY",
    key: "inventory",
    pattern: /\b(inventory page|stock page|low stock page)\b/,
  },
  {
    domain: "TABLES",
    key: "tables",
    pattern: /\b(table page|tables page|floor map|floor page)\b/,
  },
  {
    domain: "PAYMENTS",
    key: "payments",
    pattern: /\b(payment page|payments page|cash drawer page)\b/,
  },
  {
    domain: "LEDGER",
    key: "ledger",
    pattern: /\b(ledger page|account page|accounts page)\b/,
  },
  {
    domain: "REPORTS",
    key: "reports",
    pattern: /\b(report page|reports page)\b/,
  },
  { domain: "MENU", key: "menu", pattern: /\b(menu page|menu setup page)\b/ },
  {
    domain: "BILLS",
    key: "bill-archive",
    pattern: /\b(bill archive|bill archive page|invoice archive)\b/,
  },
  { domain: "IRD", key: "ird", pattern: /\b(ird page|fiscal page|tax page)\b/ },
  {
    domain: "SETTINGS",
    key: "settings",
    pattern: /\b(settings page|setting page)\b/,
  },
  {
    domain: "BUSINESS_DAY",
    key: "operations",
    pattern: /\b(operations page|operation page|day in page|day out page)\b/,
  },
];

export function normalizeUnderstandingText(value: unknown) {
  return String(value || "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[–—]/g, "-")
    .replace(/[-_/]+/g, " ")
    .replace(/[^a-z0-9\s']+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function understandSoftzenoMessage(
  input: AiUnderstandingInput,
): AiUnderstanding {
  const text = normalizeUnderstandingText(input.message);
  const state = input.state || {};
  const explicitModule = detectExplicitModule(text);
  const explicitDomain = detectDomain(text, explicitModule?.domain || null);
  const explicitSpeechAct = detectSpeechAct(text);
  const ownDateReference = detectDateReference(text);
  const isCorrection = detectCorrection(text);
  const isElliptical = detectEllipticalReference(text);
  const isFollowUp = detectFollowUp(text, state);

  const inheritedDomain =
    explicitDomain === "UNKNOWN" && isFollowUp
      ? normalizeStateDomain(state.lastDomain)
      : null;
  const domain = inheritedDomain || explicitDomain;
  const stateDomain = normalizeStateDomain(state.lastDomain);
  const canInheritDate =
    isFollowUp &&
    (explicitDomain === "UNKNOWN" ||
      Boolean(stateDomain && explicitDomain === stateDomain));
  const dateReference =
    ownDateReference ||
    (canInheritDate ? String(state.lastDateReference || "") || null : null);

  const hasDateExpression = Boolean(
    ownDateReference || hasExplicitCalendarDate(text),
  );
  const wantsList =
    /\b(show|list|display|give me|view|see|all|every|records?|names?|which)\b/.test(
      text,
    );
  const hasSpecificIdentifier = detectSpecificIdentifier(text, domain);

  let confidence = 0.66;
  if (domain !== "UNKNOWN") confidence += 0.12;
  if (explicitSpeechAct !== "UNKNOWN") confidence += 0.12;
  if (explicitModule) confidence += 0.04;
  if (ownDateReference) confidence += 0.03;
  if (isFollowUp && inheritedDomain) confidence -= 0.02;
  if (isCorrection) confidence += 0.02;

  return {
    normalizedText: text,
    speechAct: explicitSpeechAct,
    domain,
    confidence: Math.max(0, Math.min(0.99, confidence)),
    dateReference,
    hasDateExpression,
    wantsList,
    hasSpecificIdentifier,
    explicitModuleKey: explicitModule?.key || null,
    isFollowUp,
    isCorrection,
    isElliptical,
    hasExplicitDomain: explicitDomain !== "UNKNOWN",
    hasExplicitSpeechAct: explicitSpeechAct !== "UNKNOWN",
    hasExplicitDateReference: Boolean(ownDateReference),
    resolvedPendingClarification: false,
    referenceSource: inheritedDomain ? "CONVERSATION" : "EXPLICIT",
  };
}

export function detectSpeechAct(textValue: string): AiAgentSpeechAct {
  const text = normalizeUnderstandingText(textValue);
  if (!text) return "UNKNOWN";

  if (
    /\b(compare|comparison|versus|vs|difference|better than|worse than)\b/.test(
      text,
    )
  ) {
    return "COMPARE";
  }

  if (
    /\b(improve|increase|grow|boost|recommend|suggest|analyse|analyze|trend|insight|why)\b/.test(
      text,
    ) &&
    /\b(sale|sales|revenue|business|performance|stock|inventory|bill|bills|order|orders)\b/.test(
      text,
    )
  ) {
    return "ANALYZE";
  }

  // Workflow wording must win over words such as "total bills".
  if (
    !/\bhow many\b/.test(text) &&
    (/\b(how to|how do i|how can i|how should i|how is|how are|guide me|show me how|steps? to|process to|procedure|done how|is done how|are done how|checking .* done how)\b/.test(
      text,
    ) ||
      /\bhow\b.*\b(check|open|start|close|find|view|see|use|perform|do|make|print|settle|finalize|finalise|add|create)\b/.test(
        text,
      ))
  ) {
    return "HOW_TO";
  }

  if (
    /\b(how many|how much|number of|count of|count the|total number|total bills|total orders|total tables|total vat|vat collected)\b/.test(
      text,
    )
  ) {
    return "COUNT";
  }

  if (
    /\b(main feature|main features|purpose|what is|what are|what does|explain|tell me about|describe|meaning of)\b/.test(
      text,
    ) ||
    /^(?:the\s+)?(?:pos|orders?|inventory|tables?|payments?|ledger|reports?|menu|bill archive|ird|fiscal|settings|operations)\s+page$/.test(
      text,
    )
  ) {
    return "EXPLAIN";
  }

  if (
    /\b(where is|where can i|take me to|go to|navigate|open the page)\b/.test(
      text,
    )
  ) {
    return "NAVIGATE";
  }

  if (
    /\b(find|search|locate|lookup|look up|reprint|open bill|open invoice)\b/.test(
      text,
    )
  ) {
    return "FIND";
  }

  if (
    /\b(show|list|display|give me|view|see|check|send me|what were|what was|what happened)\b/.test(
      text,
    ) ||
    /\b(?:what|which)\s+(?:bills?|invoices?|receipts?)\s+(?:are|were)\s+there\b/.test(
      text,
    ) ||
    /^(?:what|which)\s+(?:bills?|invoices?|receipts?)\b/.test(text)
  ) {
    return "SHOW";
  }

  if (
    /^(start|open|close|end|finish|create|make|apply|cancel|move|transfer|settle)\b/.test(
      text,
    )
  ) {
    return "EXECUTE";
  }

  return "UNKNOWN";
}

export function detectDateReference(textValue: string): string | null {
  const text = normalizeUnderstandingText(textValue);

  // In a repair turn, "all the bills till now" means the full history.
  if (
    /\ball(?: the)?\s+(?:bill|bills|invoice|invoices)\b.*\b(till now|until now|up to now|so far)\b/.test(
      text,
    )
  ) {
    return "all time";
  }

  if (
    /\b(all time|lifetime|overall|from beginning|from the beginning|since beginning|from start|entire history|complete history)\b/.test(
      text,
    )
  ) {
    return "all time";
  }

  if (
    /\b(till now|until now|up to now|so far|today so far|so far today)\b/.test(
      text,
    )
  ) {
    return "today so far";
  }

  if (/\byesterday\b/.test(text)) return "yesterday";
  if (/\btoday\b/.test(text)) return "today";
  if (/\b(this week|current week)\b/.test(text)) return "this week";
  if (/\b(last week|previous week)\b/.test(text)) return "previous week";
  if (/\b(this month|current month)\b/.test(text)) return "this month";
  if (/\b(last month|previous month)\b/.test(text)) return "previous month";

  const iso = text.match(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/);
  if (iso) return iso[0];

  const dayFirst = text.match(
    /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?\b/,
  );
  if (dayFirst) return dayFirst[0];

  const monthFirst = text.match(
    /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+20\d{2})?\b/,
  );
  if (monthFirst) return monthFirst[0];

  return null;
}

export function detectDomain(
  textValue: string,
  explicitModuleDomain: AiAgentDomain | null = null,
): AiAgentDomain {
  const text = normalizeUnderstandingText(textValue);
  if (explicitModuleDomain) return explicitModuleDomain;

  if (
    /\b(this page|current page|what can i do here|what can we do here|where am i|page i am on)\b/.test(
      text,
    )
  ) {
    return "CURRENT_PAGE";
  }

  if (
    /\b(day in|dayin|day out|dayout|business day|operating day|open new day|start new day|start the day|start day|start business day|close day|close the day|end day|end the day|finish day|finish the day|close business|close business day|end business day|open business|open business day)\b/.test(
      text,
    )
  ) {
    return "BUSINESS_DAY";
  }

  if (/\b(bill|bills|billing|invoice|invoices|receipt|receipts)\b/.test(text))
    return "BILLS";
  if (
    /\b(low stock|low stocks|zero stock|out of stock|inventory|stock|stocks|restock|reorder)\b/.test(
      text,
    )
  )
    return "INVENTORY";
  if (/\b(sale|sales|revenue|earning|earnings|income|turnover)\b/.test(text))
    return "SALES";
  if (
    /\b(order|orders|kot|bot|kitchen order|bar order|takeaway|take away)\b/.test(
      text,
    )
  )
    return "ORDERS";
  if (
    /\b(table|tables|area|areas|floor|floors|floor area|floor areas|free table|occupied table|billed table|reserved table)\b/.test(
      text,
    )
  )
    return "TABLES";
  if (
    /\b(payment|payments|cash summary|cash drawer|cash in|cash out|collection|collections|settlement)\b/.test(
      text,
    )
  )
    return "PAYMENTS";
  if (
    /\b(ledger|ledgers|credit account|due account|receivable|payable)\b/.test(
      text,
    )
  )
    return "LEDGER";
  if (
    /\b(menu|menu item|menu items|category|categories|department|departments)\b/.test(
      text,
    )
  )
    return "MENU";
  if (/\b(pos|point of sale)\b/.test(text)) return "POS";
  if (/\b(report|reports|reporting)\b/.test(text)) return "REPORTS";
  if (/\b(ird|fiscal|vat|pan|tax invoice|tax compliance)\b/.test(text))
    return "IRD";
  if (
    /\b(settings|configuration|preference|preferences|permission|permissions|role|roles)\b/.test(
      text,
    )
  )
    return "SETTINGS";
  if (/\b(softzeno|what can you do|who are you|help me)\b/.test(text))
    return "GENERAL_HELP";

  return "UNKNOWN";
}

function detectExplicitModule(text: string) {
  return MODULE_PATTERNS.find((entry) => entry.pattern.test(text)) || null;
}

function hasExplicitCalendarDate(text: string) {
  return (
    /\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/.test(text) ||
    /\b\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?\b/.test(
      text,
    ) ||
    /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:\s+20\d{2})?\b/.test(
      text,
    )
  );
}

function detectSpecificIdentifier(text: string, domain: AiAgentDomain) {
  if (domain === "BILLS") {
    // Dates such as "20 June" must never be treated as bill identifiers.
    if (detectDateReference(text) || hasExplicitCalendarDate(text))
      return false;

    return (
      /\b(?:invoice|bill)\s*(?:number|no|code)\s*[#:]?\s*[a-z0-9][a-z0-9\/-]{1,}\b/.test(
        text,
      ) ||
      /\b(?:invoice|bill)\s*#\s*[a-z0-9][a-z0-9\/-]{1,}\b/.test(text) ||
      /\b\d{4}\/\d{2}-\d{4,8}\b/.test(text) ||
      /\b(?:customer|phone|pan|vat)\b/.test(text)
    );
  }

  if (domain === "TABLES" || domain === "ORDERS") {
    return /\b[a-z]{1,3}[- ]?\d{1,3}\b/.test(text);
  }

  return false;
}

function detectCorrection(text: string) {
  return /^(no(?:pe)?|actually|instead|not that|i mean|i meant|sorry)\b/.test(
    text,
  );
}

function detectEllipticalReference(text: string) {
  return (
    /^(today|yesterday|all time|this week|last week|this month|last month)$/.test(
      text,
    ) ||
    /^(all|all of them|show all|view all|see all|only those|only low stock|the previous one|same date|same period)$/.test(
      text,
    ) ||
    /^(what about|how about|and what about)\b/.test(text)
  );
}

function detectFollowUp(text: string, state: AiRuntimeState) {
  if (!state.lastDomain && !state.pendingClarification) return false;
  const wordCount = text.split(" ").filter(Boolean).length;
  return (
    /^(and|also|what about|how about|and what about|compare|which|show|list|count|how many|how much|those|them|it|same|then|today|yesterday|all time|all of them|view all|see all|show all|only|no|actually|instead|not that|i mean|i meant)\b/.test(
      text,
    ) ||
    /\b(previous result|same date|same period|those bills|those orders|that item|the previous one|all of them|view all|see all)\b/.test(
      text,
    ) ||
    wordCount <= 4
  );
}

function normalizeStateDomain(value: unknown): AiAgentDomain | null {
  const normalized = String(value || "").toUpperCase() as AiAgentDomain;
  const allowed = new Set<AiAgentDomain>([
    "BUSINESS_DAY",
    "BILLS",
    "SALES",
    "PAYMENTS",
    "ORDERS",
    "TABLES",
    "INVENTORY",
    "MENU",
    "LEDGER",
    "REPORTS",
    "POS",
    "IRD",
    "SETTINGS",
    "CURRENT_PAGE",
    "GENERAL_HELP",
    "UNKNOWN",
  ]);
  return allowed.has(normalized) && normalized !== "UNKNOWN"
    ? normalized
    : null;
}
