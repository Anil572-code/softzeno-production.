import type {
  AiAgentDomain,
  AiAgentSpeechAct,
} from "./ai-understanding-engine";
import type { AiRuntimeAction, AiRuntimeToolName } from "./ai-runtime-types";

export type AiUnderstandingRegressionCase = {
  input: string;
  expectedSpeechAct: AiAgentSpeechAct;
  expectedDomain: AiAgentDomain;
  expectedAction: AiRuntimeAction;
  expectedTool: AiRuntimeToolName;
  note: string;
};

export const SOFTZENO_AI_UNDERSTANDING_CASES: AiUnderstandingRegressionCase[] =
  [
    {
      input: "how to day in",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "BUSINESS_DAY",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Grounded Day In workflow.",
    },
    {
      input: "Day out is done how",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "BUSINESS_DAY",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Nepali-style word order must resolve to Day Out guidance.",
    },
    {
      input: "how to open new day",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "BUSINESS_DAY",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Open new day is Day In.",
    },
    {
      input: "Checking of yesterday bills is done how",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "BILLS",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Explain how to check bills instead of fetching them.",
    },
    {
      input: "how to check yesterday bills",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "BILLS",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "How-to intent remains workflow guidance.",
    },
    {
      input: "show yesterday bills",
      expectedSpeechAct: "SHOW",
      expectedDomain: "BILLS",
      expectedAction: "RUN_TOOL",
      expectedTool: "bill_summary",
      note: "Show intent fetches live bill data.",
    },
    {
      input: "How many bills are there till now?",
      expectedSpeechAct: "COUNT",
      expectedDomain: "BILLS",
      expectedAction: "RUN_TOOL",
      expectedTool: "bill_summary",
      note: "Till now means today so far.",
    },
    {
      input: "how to check low stocks",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "INVENTORY",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Explain low-stock workflow.",
    },
    {
      input: "low stocks",
      expectedSpeechAct: "UNKNOWN",
      expectedDomain: "INVENTORY",
      expectedAction: "ASK_CLARIFICATION",
      expectedTool: "none",
      note: "Bare phrase must clarify show versus explain.",
    },
    {
      input: "list all the low-stocks",
      expectedSpeechAct: "SHOW",
      expectedDomain: "INVENTORY",
      expectedAction: "RUN_TOOL",
      expectedTool: "low_stock",
      note: "List intent fetches live low-stock data.",
    },
    {
      input: "what is the main feature of order page",
      expectedSpeechAct: "EXPLAIN",
      expectedDomain: "ORDERS",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Use grounded Orders knowledge and never invent features.",
    },
    {
      input: "What is the main feature of this page",
      expectedSpeechAct: "EXPLAIN",
      expectedDomain: "CURRENT_PAGE",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Use route-aware page knowledge.",
    },
    {
      input: "What can we do to improve our sales?",
      expectedSpeechAct: "ANALYZE",
      expectedDomain: "SALES",
      expectedAction: "RUN_TOOL",
      expectedTool: "business_reasoning",
      note: "Business advice must use live backend analysis.",
    },
    {
      input: "What happened on 20 June?",
      expectedSpeechAct: "SHOW",
      expectedDomain: "UNKNOWN",
      expectedAction: "ASK_CLARIFICATION",
      expectedTool: "none",
      note: "Date without a business subject is ambiguous.",
    },
    {
      input: "how to take order",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "ORDERS",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Order-taking guidance must come from grounded knowledge.",
    },
    {
      input: "how to print provisional bill",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "BILLS",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Provisional billing workflow must remain grounded.",
    },
    {
      input: "I need help with final billing",
      expectedSpeechAct: "UNKNOWN",
      expectedDomain: "BILLS",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Final billing phrase must select verified workflow even without how-to wording.",
    },
    {
      input: "what is KOT and BOT",
      expectedSpeechAct: "EXPLAIN",
      expectedDomain: "ORDERS",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "KOT/BOT explanation must use configured routing knowledge.",
    },
  ];

export type AiConversationRegressionTurn = {
  input: string;
  expectedAction: AiRuntimeAction;
  expectedTool: AiRuntimeToolName;
  expectedDomain: AiAgentDomain;
  expectedSpeechAct: AiAgentSpeechAct;
  expectedDateReference?: string | null;
  expectedEffectiveMessageIncludes?: string[];
};

export type AiConversationRegressionCase = {
  name: string;
  initialPageContext?: string;
  turns: AiConversationRegressionTurn[];
  note: string;
};

export const SOFTZENO_AI_CONVERSATION_CASES: AiConversationRegressionCase[] = [
  {
    name: "bill clarification completed by date-only reply",
    turns: [
      {
        input: "bills",
        expectedAction: "ASK_CLARIFICATION",
        expectedTool: "none",
        expectedDomain: "BILLS",
        expectedSpeechAct: "UNKNOWN",
      },
      {
        input: "today",
        expectedAction: "RUN_TOOL",
        expectedTool: "bill_summary",
        expectedDomain: "BILLS",
        expectedSpeechAct: "SHOW",
        expectedDateReference: "today",
        expectedEffectiveMessageIncludes: ["today", "bills"],
      },
    ],
    note: "A date-only reply must complete the pending bill request.",
  },
  {
    name: "inventory context wins over current page",
    initialPageContext: "tables",
    turns: [
      {
        input: "I want to see all the stocks",
        expectedAction: "RUN_TOOL",
        expectedTool: "inventory_summary",
        expectedDomain: "INVENTORY",
        expectedSpeechAct: "SHOW",
      },
      {
        input: "I want to view all",
        expectedAction: "RUN_TOOL",
        expectedTool: "inventory_summary",
        expectedDomain: "INVENTORY",
        expectedSpeechAct: "SHOW",
        expectedEffectiveMessageIncludes: ["stock"],
      },
    ],
    note: "Recent explicit inventory context must outrank the Tables page.",
  },
  {
    name: "repair turn changes today bills to all time",
    turns: [
      {
        input: "show today bills",
        expectedAction: "RUN_TOOL",
        expectedTool: "bill_summary",
        expectedDomain: "BILLS",
        expectedSpeechAct: "SHOW",
        expectedDateReference: "today",
      },
      {
        input: "No I mean all the bill till now",
        expectedAction: "RUN_TOOL",
        expectedTool: "bill_summary",
        expectedDomain: "BILLS",
        expectedSpeechAct: "SHOW",
        expectedDateReference: "all time",
        expectedEffectiveMessageIncludes: ["all time", "bills"],
      },
    ],
    note: "Correction language must revise the previous request.",
  },
  {
    name: "ambiguous date retains date after domain clarification",
    turns: [
      {
        input: "What happened on 20 June?",
        expectedAction: "ASK_CLARIFICATION",
        expectedTool: "none",
        expectedDomain: "UNKNOWN",
        expectedSpeechAct: "SHOW",
        expectedDateReference: "20 june",
      },
      {
        input: "bills",
        expectedAction: "RUN_TOOL",
        expectedTool: "bill_summary",
        expectedDomain: "BILLS",
        expectedSpeechAct: "SHOW",
        expectedDateReference: "20 june",
        expectedEffectiveMessageIncludes: ["20 june", "bills"],
      },
    ],
    note: "The date must survive while the user supplies only the domain.",
  },
  {
    name: "low-stock clarification keeps low-stock sub-intent",
    turns: [
      {
        input: "low stocks",
        expectedAction: "ASK_CLARIFICATION",
        expectedTool: "none",
        expectedDomain: "INVENTORY",
        expectedSpeechAct: "UNKNOWN",
      },
      {
        input: "show them",
        expectedAction: "RUN_TOOL",
        expectedTool: "low_stock",
        expectedDomain: "INVENTORY",
        expectedSpeechAct: "SHOW",
        expectedEffectiveMessageIncludes: ["low stock"],
      },
    ],
    note: "The pending low-stock subject must not degrade to inventory summary.",
  },
];

export const SOFTZENO_AI_V3_SINGLE_TURN_CASES: AiUnderstandingRegressionCase[] =
  [
    {
      input: "How to see total bills",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "BILLS",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "How-to wording must win over total/count wording.",
    },
    {
      input: "lest all the low stocks",
      expectedSpeechAct: "SHOW",
      expectedDomain: "INVENTORY",
      expectedAction: "RUN_TOOL",
      expectedTool: "low_stock",
      note: "Conservative operational typo repair: lest -> list.",
    },
  ];

export const SOFTZENO_AI_V31_SINGLE_TURN_CASES: AiUnderstandingRegressionCase[] =
  [
    {
      input: "what bills are there of yesterday",
      expectedSpeechAct: "SHOW",
      expectedDomain: "BILLS",
      expectedAction: "RUN_TOOL",
      expectedTool: "bill_summary",
      note: "What-bills wording is an explicit live-data request.",
    },
    {
      input: "give me 20 june bills",
      expectedSpeechAct: "SHOW",
      expectedDomain: "BILLS",
      expectedAction: "RUN_TOOL",
      expectedTool: "bill_summary",
      note: "A calendar date must outrank bill-identifier detection.",
    },
    {
      input: "how to end day",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "BUSINESS_DAY",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Explicit end-day wording must outrank previous bill context.",
    },
    {
      input: "what is business day",
      expectedSpeechAct: "EXPLAIN",
      expectedDomain: "BUSINESS_DAY",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Definition requests must not expand into both workflows.",
    },
    {
      input: "table page",
      expectedSpeechAct: "EXPLAIN",
      expectedDomain: "TABLES",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "A module phrase is not a table-record lookup.",
    },
    {
      input: "give me area details",
      expectedSpeechAct: "SHOW",
      expectedDomain: "TABLES",
      expectedAction: "RUN_TOOL",
      expectedTool: "floor_area_summary",
      note: "Area requests use the floor-area summary tool.",
    },
    {
      input: "show all the area details",
      expectedSpeechAct: "SHOW",
      expectedDomain: "TABLES",
      expectedAction: "RUN_TOOL",
      expectedTool: "floor_area_summary",
      note: "Plural area details use the floor-area summary tool.",
    },
    {
      input: "compare floor areas",
      expectedSpeechAct: "COMPARE",
      expectedDomain: "TABLES",
      expectedAction: "RUN_TOOL",
      expectedTool: "floor_area_comparison",
      note: "Area comparisons use the dedicated comparison tool.",
    },
    {
      input: "how to add new tables",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "TABLES",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Table creation uses verified Tables knowledge.",
    },
    {
      input: "how to add new areas",
      expectedSpeechAct: "HOW_TO",
      expectedDomain: "TABLES",
      expectedAction: "DIRECT_ANSWER",
      expectedTool: "none",
      note: "Area creation uses verified Tables knowledge.",
    },
  ];

export const SOFTZENO_AI_V31_CONVERSATION_CASES: AiConversationRegressionCase[] =
  [
    {
      name: "request for more information does not execute pending tool",
      turns: [
        {
          input: "bills",
          expectedAction: "ASK_CLARIFICATION",
          expectedTool: "none",
          expectedDomain: "BILLS",
          expectedSpeechAct: "UNKNOWN",
        },
        {
          input: "need more information",
          expectedAction: "ASK_CLARIFICATION",
          expectedTool: "none",
          expectedDomain: "BILLS",
          expectedSpeechAct: "UNKNOWN",
        },
      ],
      note: "Asking for more details must repeat the clarification, not run a bill tool.",
    },
    {
      name: "explicit end-day intent outranks bill conversation",
      turns: [
        {
          input: "show today bills",
          expectedAction: "RUN_TOOL",
          expectedTool: "bill_summary",
          expectedDomain: "BILLS",
          expectedSpeechAct: "SHOW",
          expectedDateReference: "today",
        },
        {
          input: "how to end day",
          expectedAction: "DIRECT_ANSWER",
          expectedTool: "none",
          expectedDomain: "BUSINESS_DAY",
          expectedSpeechAct: "HOW_TO",
        },
      ],
      note: "A clear new domain always outranks recent conversation context.",
    },
  ];
