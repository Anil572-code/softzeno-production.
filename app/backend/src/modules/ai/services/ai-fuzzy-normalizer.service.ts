import { Injectable } from "@nestjs/common";

export type AiFuzzyCorrection = {
  from: string;
  to: string;
  reason: string;
};

export type AiFuzzyNormalizationResult = {
  originalText: string;
  normalizedText: string;
  corrections: AiFuzzyCorrection[];
  corrected: boolean;
};

@Injectable()
export class AiFuzzyNormalizerService {
  private readonly knownWords = [
    "hello",
    "hi",
    "pos",
    "menu",
    "table",
    "tables",
    "order",
    "orders",
    "bill",
    "bills",
    "cash",
    "stock",
    "stocks",
    "inventory",
    "recipe",
    "settings",
    "reports",
    "ledger",
    "payment",
    "payments",
    "softzeno",
    "dashboard",
    "operation",
    "operations",
    "area",
    "areas",
    "floor",
    "starter",
    "category",
    "categories",
    "business",
    "day",
    "today",
    "yesterday",
    "start",
    "open",
    "close",
    "current",
    "improve",
    "sales",
  ];

  private readonly commonWords = new Set([
    "a",
    "about",
    "all",
    "an",
    "and",
    "are",
    "as",
    "at",
    "be",
    "business",
    "by",
    "can",
    "check",
    "close",
    "current",
    "day",
    "do",
    "does",
    "for",
    "from",
    "had",
    "has",
    "have",
    "help",
    "here",
    "how",
    "i",
    "in",
    "is",
    "it",
    "many",
    "me",
    "my",
    "need",
    "now",
    "of",
    "on",
    "open",
    "or",
    "our",
    "page",
    "please",
    "show",
    "so",
    "start",
    "the",
    "there",
    "this",
    "till",
    "to",
    "up",
    "us",
    "view",
    "was",
    "we",
    "were",
    "what",
    "when",
    "where",
    "which",
    "who",
    "why",
    "with",
    "yesterday",
    "you",
    "your",
  ]);

  private readonly directCorrections: Record<string, string> = {
    hy: "hi",
    hlo: "hello",
    helloo: "hello",
    wwas: "was",
    isi: "is",
    isis: "is",
    recipie: "recipe",
    recpie: "recipe",
    remaning: "remaining",
    baar: "bar",
    baaar: "bar",
    orderss: "orders",
    aboout: "about",
    todays: "today",
    tabel: "table",
    tabels: "tables",
    tablees: "tables",
    tbael: "table",
    mneu: "menu",
    pso: "pos",
    poss: "pos",
    psoo: "pos",
    poos: "pos",
    stok: "stock",
    stoks: "stock",
    stockss: "stock",
    stockes: "stock",
    seting: "settings",
    settng: "settings",
    starteres: "starter",
    dayin: "day in",
    dayout: "day out",
    bussiness: "business",
    buisness: "business",
    yestarday: "yesterday",
    yersterday: "yesterday",
    billls: "bills",
    bil: "bill",
    bll: "bill",
    lest: "list",
    lits: "list",
    lsit: "list",
    viev: "view",
    yesterdays: "yesterday",
    saless: "sales",
  };

  private normalizeBase(value: unknown) {
    return String(value || "")
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[–—]/g, "-")
      .replace(/[-_/]+/g, " ")
      .replace(/[?.!,;:]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  private distance(a: string, b: string) {
    const aa = a.toLowerCase();
    const bb = b.toLowerCase();
    const dp = Array.from({ length: aa.length + 1 }, () =>
      Array(bb.length + 1).fill(0),
    );

    for (let i = 0; i <= aa.length; i += 1) dp[i][0] = i;
    for (let j = 0; j <= bb.length; j += 1) dp[0][j] = j;

    for (let i = 1; i <= aa.length; i += 1) {
      for (let j = 1; j <= bb.length; j += 1) {
        const cost = aa[i - 1] === bb[j - 1] ? 0 : 1;
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,
          dp[i][j - 1] + 1,
          dp[i - 1][j - 1] + cost,
        );
      }
    }

    return dp[aa.length][bb.length];
  }

  private bestKnownWord(word: string) {
    if (!word || word.length < 3) return null;
    if (/^[a-z]{1,3}[- ]?\d{1,3}$/i.test(word)) return null;
    if (/^\d+$/.test(word)) return null;
    if (this.knownWords.includes(word) || this.commonWords.has(word))
      return null;

    let best: { word: string; distance: number } | null = null;
    for (const known of this.knownWords) {
      const distance = this.distance(word, known);
      if (!best || distance < best.distance) best = { word: known, distance };
    }

    if (!best) return null;
    if (word[0] !== best.word[0]) return null;
    if (Math.abs(word.length - best.word.length) > 1) return null;
    return best.distance <= 1 ? best.word : null;
  }

  normalize(message: unknown): AiFuzzyNormalizationResult {
    const originalText = String(message || "");
    const corrections: AiFuzzyCorrection[] = [];

    let text = this.normalizeBase(originalText);

    const phraseCorrections: Array<[RegExp, string, string]> = [
      [/\bwho you are\b/g, "who are you", "word-order"],
      [/\bhow in start\b/g, "how to start", "word-order"],
      [/\bhow in open\b/g, "how to open", "word-order"],
      [/\bhow in close\b/g, "how to close", "word-order"],
      [/\bdayin\b/g, "day in", "workflow-alias"],
      [/\bdayout\b/g, "day out", "workflow-alias"],
      [/\btoday's\b/g, "today", "date-normalization"],
      [/\byesterday's\b/g, "yesterday", "date-normalization"],
      [/\bno i means?\b/g, "no i mean", "repair-turn"],
      [/\bnot this i mean\b/g, "no i mean", "repair-turn"],
      [/\bactually i means?\b/g, "actually i mean", "repair-turn"],
      [/\bis\s+is\b/g, "is", "typo"],
      [/\bground hall\b/g, "ground floor", "area-alias"],
      [/\bgroundfloor\b/g, "ground floor", "area-alias"],
      [/\bmainhall\b/g, "main hall", "area-alias"],
      [/\bhow will you assist me\b/g, "what can you do", "capability-alias"],
      [/\bhow can you assist me\b/g, "what can you do", "capability-alias"],
      [/\bhow will you help me\b/g, "what can you do", "capability-alias"],
      [/\bare you fine\b/g, "how are you", "small-talk-alias"],
      [/\bare you ok\b/g, "how are you", "small-talk-alias"],
    ];

    for (const [pattern, replacement, reason] of phraseCorrections) {
      if (pattern.test(text)) {
        text = text.replace(pattern, replacement);
        corrections.push({ from: pattern.source, to: replacement, reason });
      }
    }

    const correctedWords = text
      .split(" ")
      .filter(Boolean)
      .map((word) => {
        const direct = this.directCorrections[word];
        if (direct && direct !== word) {
          corrections.push({
            from: word,
            to: direct,
            reason: "known-spelling",
          });
          return direct;
        }

        const closest = this.bestKnownWord(word);
        if (closest && closest !== word) {
          corrections.push({
            from: word,
            to: closest,
            reason: "fuzzy-domain-word",
          });
          return closest;
        }

        return word;
      });

    text = correctedWords.join(" ").replace(/\s+/g, " ").trim();

    return {
      originalText,
      normalizedText: text,
      corrections,
      corrected: corrections.length > 0,
    };
  }
}
