import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../database/prisma/prisma.service';

export type AiConversationState = {
  lastTableCode?: string;
  lastAreaName?: string;
  lastItemName?: string;
  lastModuleName?: string;
  lastDateLabel?: string;
};

@Injectable()
export class AiConversationStateService {
  constructor(private readonly prisma: PrismaService) {}

  private get aiClient() {
    return this.prisma as any;
  }

  private normalize(value: unknown) {
    return String(value || '')
      .toLowerCase()
      .replace(/[?.!,]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractFromText(value: unknown): AiConversationState {
    const raw = String(value || '');
    const text = this.normalize(raw);
    const tableMatch = /\b([a-z]{1,3})[-\s]?(\d{1,3})\b/i.exec(raw);
    const areaMatch = /\b(main hall|ground hall|ground floor|first floor|second floor|roof top|garden area|outdoor area|indoor hall)\b/i.exec(raw);
    const moduleMatch = /\b(dashboard|pos|table|tables|orders|menu|inventory|payments|ledger|bill archive|ird|fiscal|reports|settings|operations)\b/i.exec(raw);
    const itemMatch = /\b([a-z][a-z\s]{1,35})\s+(?:stock|recipe|mapping)\b/i.exec(raw);
    const dateMatch = /\b(today|yesterday|all time|this week|previous week|last week|last 7 days)\b/i.exec(raw);

    return {
      lastTableCode: tableMatch ? `${tableMatch[1].toUpperCase()}-${tableMatch[2]}` : undefined,
      lastAreaName: areaMatch?.[1],
      lastModuleName: moduleMatch?.[1],
      lastItemName: itemMatch?.[1]?.replace(/\b(what|is|show|find|check)\b/gi, '').trim(),
      lastDateLabel: dateMatch?.[1],
    };
  }

  private merge(base: AiConversationState, next: AiConversationState): AiConversationState {
    return {
      lastTableCode: base.lastTableCode || next.lastTableCode,
      lastAreaName: base.lastAreaName || next.lastAreaName,
      lastItemName: base.lastItemName || next.lastItemName,
      lastModuleName: base.lastModuleName || next.lastModuleName,
      lastDateLabel: base.lastDateLabel || next.lastDateLabel,
    };
  }

  async getState(input: {
    businessId: string;
    conversationId?: string | null;
    currentMessage: string;
  }): Promise<AiConversationState> {
    let state = this.extractFromText(input.currentMessage);

    try {
      if (!input.conversationId || !this.aiClient.aiMessage?.findMany) {
        return state;
      }

      const rows = await this.aiClient.aiMessage.findMany({
        where: {
          businessId: input.businessId,
          conversationId: input.conversationId,
        },
        orderBy: { createdAt: 'desc' },
        take: 12,
      });

      for (const row of rows || []) {
        state = this.merge(state, this.extractFromText(row?.content));
      }
    } catch {
      return state;
    }

    return state;
  }
}