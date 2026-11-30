import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma/prisma.service";
import {
  AI_CONVERSATION_STATE_VERSION,
  type AiConversationSemanticState,
} from "./ai-canonical-plan.types";
import type { AiRuntimeState } from "./ai-runtime-types";

@Injectable()
export class AiRuntimeMemoryService {
  constructor(private readonly prisma: PrismaService) {}

  async load(
    businessId: string,
    conversationId?: string | null,
  ): Promise<AiRuntimeState> {
    if (!conversationId) return {};
    try {
      const rows = await (this.prisma as any).aiMessage?.findMany({
        where: { businessId, conversationId },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      if (!Array.isArray(rows)) return {};

      for (const row of rows) {
        const state = row?.metadata?.aiRuntime?.state;
        if (state && typeof state === "object") return state as AiRuntimeState;
      }

      const fallback: AiRuntimeState = {};
      for (const row of rows) {
        const content = String(row?.content || "");
        const table = this.extractTableToken(content);
        if (table && !fallback.lastTableName) fallback.lastTableName = table;
        if (
          /\b(bill|invoice|paid|payment)\b/i.test(content) &&
          table &&
          !fallback.lastBillTableName
        ) {
          fallback.lastBillTableName = table;
        }
      }
      return fallback;
    } catch {
      return {};
    }
  }

  async loadV41(input: {
    businessId: string;
    actorUserId: string;
    conversationId?: string | null;
  }): Promise<AiConversationSemanticState | null> {
    const conversationId = String(input.conversationId || "").trim();
    const actorUserId = String(input.actorUserId || "").trim();
    if (!conversationId || !actorUserId) return null;

    try {
      const client = this.prisma as any;
      if (!client.aiConversation?.findFirst || !client.aiMessage?.findMany) {
        return null;
      }
      const conversation = await client.aiConversation.findFirst({
        where: {
          id: conversationId,
          businessId: input.businessId,
          userId: actorUserId,
        },
        select: { id: true },
      });
      if (!conversation) return null;

      const rows = await client.aiMessage.findMany({
        where: {
          businessId: input.businessId,
          conversationId,
          userId: actorUserId,
          role: "ASSISTANT",
        },
        orderBy: { createdAt: "desc" },
        take: 30,
        select: { metadata: true },
      });
      if (!Array.isArray(rows)) return null;

      for (const row of rows) {
        const candidate = row?.metadata?.aiRuntime?.stateV4_1;
        if (this.isV41State(candidate)) {
          return candidate;
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  merge(
    current: AiRuntimeState,
    patch?: Partial<AiRuntimeState> | null,
  ): AiRuntimeState {
    const next: AiRuntimeState = { ...(current || {}) };
    if (!patch) return next;
    for (const [key, value] of Object.entries(patch) as [
      keyof AiRuntimeState,
      any,
    ][]) {
      if (value === undefined) continue;
      (next as any)[key] = value;
    }
    return next;
  }

  private isV41State(value: unknown): value is AiConversationSemanticState {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const record = value as Record<string, unknown>;
    return (
      record.stateVersion === AI_CONVERSATION_STATE_VERSION &&
      typeof record.currentDomain === "string" &&
      typeof record.activeBusinessDomain === "string" &&
      Array.isArray(record.statuses) &&
      Array.isArray(record.orderTypes) &&
      Array.isArray(record.sort) &&
      Array.isArray(record.entities) &&
      typeof record.updatedAt === "string"
    );
  }

  private extractTableToken(message: string) {
    const text = String(message || "")
      .toUpperCase()
      .replace(/\s+/g, " ")
      .trim();
    const match = /\b([A-Z]{1,3})[-\s]?(\d{1,3})\b/.exec(text);
    return match ? `${match[1]}-${match[2]}` : null;
  }
}
