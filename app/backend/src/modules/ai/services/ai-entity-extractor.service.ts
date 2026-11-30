import { Injectable } from '@nestjs/common';
import { AiFuzzyCorrection, AiFuzzyNormalizerService } from './ai-fuzzy-normalizer.service';

export type AiDateEntity = {
  raw?: string;
  label?: string;
  kind?: 'TODAY' | 'YESTERDAY' | 'EXACT_DATE' | 'ALL_TIME' | 'THIS_WEEK' | 'PREVIOUS_WEEK' | 'LAST_7_DAYS' | 'UNKNOWN';
  year?: number;
  month?: number;
  day?: number;
};

export type AiExtractedEntities = {
  normalizedText: string;
  originalText: string;
  corrections: AiFuzzyCorrection[];
  corrected: boolean;
  tableCode?: string;
  itemName?: string;
  moduleName?: string;
  paymentMethod?: string;
  date?: AiDateEntity;
  areaName?: string;
  categoryName?: string;
};

const MONTHS = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

@Injectable()
export class AiEntityExtractorService {
  constructor(private readonly fuzzy: AiFuzzyNormalizerService) {}

  normalize(message: string) {
    return this.fuzzy.normalize(message).normalizedText;
  }

  extract(message: string): AiExtractedEntities {
    const fuzzy = this.fuzzy.normalize(message);
    const normalizedText = fuzzy.normalizedText;

    return {
      normalizedText,
      originalText: fuzzy.originalText,
      corrections: fuzzy.corrections,
      corrected: fuzzy.corrected,
      tableCode: this.extractTableCode(normalizedText),
      itemName: this.extractItemName(normalizedText),
      moduleName: this.extractModuleName(normalizedText),
      paymentMethod: this.extractPaymentMethod(normalizedText),
      date: this.extractDate(normalizedText),
      areaName: this.extractAreaName(normalizedText),
      categoryName: this.extractCategoryName(normalizedText),
    };
  }

  private cleanEntity(value: string) {
    return String(value || '')
      .replace(/\b(what|is|show|find|check|tell|me|about|all|available|current|the|of|in|for)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractTableCode(text: string) {
    const match = /\b([a-z]{1,3})[- ]?(\d{1,3})\b/.exec(text);
    return match ? `${match[1].toUpperCase()}-${match[2]}` : undefined;
  }

  private extractItemName(text: string) {
    const beforeKeyword = /\b(?:what is|show|find|check|tell me about)?\s*([a-z][a-z\s]{1,40})\s+(?:stock|recipe|mapping|ingredient|ingredients)\b/.exec(text);
    if (beforeKeyword?.[1]) {
      const cleaned = this.cleanEntity(beforeKeyword[1]);
      if (cleaned && !['stock', 'recipe', 'mapping', 'inventory', 'menu'].includes(cleaned)) return cleaned;
    }

    const afterKeyword = /\b(?:stock|recipe|mapping|ingredient|ingredients)\s+(?:of|for)?\s*([a-z][a-z\s]{1,40})\b/.exec(text);
    if (afterKeyword?.[1]) {
      const cleaned = this.cleanEntity(afterKeyword[1]);
      if (cleaned && !['stock', 'recipe', 'mapping', 'inventory', 'menu'].includes(cleaned)) return cleaned;
    }

    return undefined;
  }

  private extractModuleName(text: string) {
    const modules = [
      'dashboard',
      'pos',
      'table',
      'tables',
      'orders',
      'menu',
      'inventory',
      'payments',
      'ledger',
      'bill archive',
      'ird',
      'fiscal',
      'reports',
      'settings',
      'operations',
      'cash',
      'stock',
    ];
    return modules.find((moduleName) => text.includes(moduleName));
  }

  private extractPaymentMethod(text: string) {
    if (/\bcash\b/.test(text)) return 'CASH';
    if (/\bqr\b/.test(text)) return 'QR';
    if (/\bcard\b/.test(text)) return 'CARD';
    if (/\bcredit\b/.test(text)) return 'CREDIT';
    return undefined;
  }

  private extractAreaName(text: string) {
    const areaMatch = /\b(main hall|ground floor|first floor|second floor|roof top|rooftop|garden area|outdoor area|indoor hall|vip lounge)\b/i.exec(text);
    if (!areaMatch) return undefined;
    const value = areaMatch[1].toLowerCase();
    if (value === 'rooftop') return 'roof top';
    return value;
  }

  private extractCategoryName(text: string) {
    const direct = /\b(starter|momo|pizza|burger|drink|drinks|hookah|main course|biryani|rice|noodle|noodles|snack|snacks)\b/i.exec(text);
    return direct?.[1]?.toLowerCase();
  }

  private extractDate(text: string): AiDateEntity | undefined {
    const now = new Date();
    const nepalNow = new Date(now.getTime() + (5 * 60 + 45) * 60 * 1000);
    const currentYear = nepalNow.getUTCFullYear();

    if (/\ball time|lifetime|overall|from start|since beginning\b/.test(text)) {
      return { raw: 'all time', kind: 'ALL_TIME', label: 'all time' };
    }

    if (/\btoday\b/.test(text)) return { raw: 'today', kind: 'TODAY', label: 'today' };
    if (/\byesterday\b/.test(text)) return { raw: 'yesterday', kind: 'YESTERDAY', label: 'yesterday' };
    if (/\blast 7 days|past 7 days|7 days\b/.test(text)) return { raw: 'last 7 days', kind: 'LAST_7_DAYS', label: 'last 7 days' };
    if (/\bthis week|current week\b/.test(text)) return { raw: 'this week', kind: 'THIS_WEEK', label: 'this week' };
    if (/\bprevious week|last week\b/.test(text)) return { raw: 'previous week', kind: 'PREVIOUS_WEEK', label: 'previous week' };

    const monthFirst = new RegExp(`\\b(${MONTHS.join('|')})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:\\s+(20\\d{2}))?\\b`, 'i').exec(text);
    if (monthFirst) {
      const month = MONTHS.indexOf(monthFirst[1].toLowerCase()) + 1;
      const day = Number(monthFirst[2]);
      const year = monthFirst[3] ? Number(monthFirst[3]) : currentYear;
      return { raw: monthFirst[0], kind: 'EXACT_DATE', year, month, day, label: `${monthFirst[1]} ${day}, ${year}` };
    }

    const dayFirst = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTHS.join('|')})(?:\\s+(20\\d{2}))?\\b`, 'i').exec(text);
    if (dayFirst) {
      const day = Number(dayFirst[1]);
      const month = MONTHS.indexOf(dayFirst[2].toLowerCase()) + 1;
      const year = dayFirst[3] ? Number(dayFirst[3]) : currentYear;
      return { raw: dayFirst[0], kind: 'EXACT_DATE', year, month, day, label: `${dayFirst[2]} ${day}, ${year}` };
    }

    return undefined;
  }
}