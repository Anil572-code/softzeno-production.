export const SOFTZENO_AI_TEST_CASES = [
  { input: "how to day in", expected: "grounded-business-day-day-in" },
  { input: "how to day-in", expected: "grounded-business-day-day-in" },
  {
    input: "how in start a business day",
    expected: "grounded-business-day-day-in",
  },
  { input: "How to day-in or day-out", expected: "grounded-business-day-both" },
  {
    input: "i need to check bills of yesterday",
    expected: "bill-summary-yesterday-list",
  },
  { input: "show yesterday bills", expected: "bill-summary-yesterday-list" },
  {
    input: "How many bills are there till now?",
    expected: "bill-summary-today-so-far",
  },
  {
    input: "How many bills are there all time?",
    expected: "bill-summary-all-time",
  },
  {
    input: "What can we do to improve our sales?",
    expected: "business-reasoning",
  },
  { input: "what is this page", expected: "grounded-page-explanation" },
  {
    input: "What happened on 20 June?",
    expected: "ambiguous-date-clarification",
  },
  {
    input: "What were sales on 20 June?",
    expected: "sales-summary-explicit-date",
  },
  { input: "Find bills from 20 June", expected: "bill-search-explicit-date" },
  { input: "whats up", expected: "smalltalk-wellbeing" },
  { input: "what are you doing", expected: "capability" },
  {
    input: "I need help with final billing",
    expected: "final-billing-guidance",
  },
  {
    input: "how to print provisional bill",
    expected: "provisional-bill-guidance",
  },
  { input: "who are you", expected: "identity" },
  { input: "how can you help me", expected: "capability" },
  { input: "Is softzeno safe", expected: "safety-answer" },
  { input: "what is pos page tell me more about it", expected: "pos-guidance" },
  { input: "Bill archive", expected: "bill-archive-knowledge" },
  { input: "19 june bills", expected: "bill-search" },
  { input: "20 june bills", expected: "bill-search" },
  { input: "This month's most selling items", expected: "top-selling-items" },
  { input: "this month sale", expected: "sales-summary-this-month" },
  { input: "last month sale", expected: "sales-summary-last-month" },
  { input: "A-1 table", expected: "table-detail" },
  { input: "T-5", expected: "table-intent-clarification" },
  { input: "yes", expected: "pending-clarification-followup" },
];
