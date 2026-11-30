import { Injectable } from "@nestjs/common";
import { PrismaService } from "../../../database/prisma/prisma.service";
import type { SoftzenoAiUser } from "./ai-permission.service";

@Injectable()
export class AiAuditService {
  constructor(private readonly prisma: PrismaService) {}

  private get aiClient() {
    return this.prisma as any;
  }

  async findOwnedConversation(input: {
    businessId: string;
    conversationId: string;
    user: SoftzenoAiUser;
  }) {
    const actorUserId = this.actorUserId(input.user);
    if (!actorUserId || !this.aiClient.aiConversation?.findFirst) return null;
    try {
      return await this.aiClient.aiConversation.findFirst({
        where: {
          id: input.conversationId,
          businessId: input.businessId,
          userId: actorUserId,
        },
      });
    } catch {
      return null;
    }
  }

  async createConversation(input: {
    businessId: string;
    user: SoftzenoAiUser;
    pageContext?: string;
    conversationId?: string;
    title: string;
  }) {
    try {
      if (input.conversationId) {
        return this.findOwnedConversation({
          businessId: input.businessId,
          conversationId: input.conversationId,
          user: input.user,
        });
      }

      if (!this.aiClient.aiConversation?.create) return null;

      return this.aiClient.aiConversation.create({
        data: {
          businessId: input.businessId,
          userId: this.actorUserId(input.user),
          userEmail: input.user.email || null,
          userRole: input.user.role || null,
          title: input.title.slice(0, 120),
          pageContext: input.pageContext || "unknown",
          status: "OPEN",
          lastMessageAt: new Date(),
        },
      });
    } catch {
      return null;
    }
  }

  async createMessage(input: {
    businessId: string;
    conversationId?: string | null;
    user: SoftzenoAiUser;
    role: "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";
    content: string;
    mode?: string;
    restricted?: boolean;
    sources?: unknown;
    metadata?: unknown;
  }) {
    try {
      if (!this.aiClient.aiMessage?.create) return null;
      return this.aiClient.aiMessage.create({
        data: this.messageData(input),
      });
    } catch {
      return null;
    }
  }

  async finalizeAssistantTurn(input: {
    businessId: string;
    conversationId?: string | null;
    user: SoftzenoAiUser;
    content: string;
    mode: string;
    restricted: boolean;
    sources?: unknown;
    metadata?: unknown;
    toolName: string;
    toolInput?: unknown;
    toolOutput?: unknown;
    toolStatus: "SUCCESS" | "DENIED" | "FAILED" | "SKIPPED";
    errorText?: string;
    durationMs?: number;
  }) {
    const actorUserId = this.actorUserId(input.user);
    const operation = async (client: any) => {
      const message = client.aiMessage?.create
        ? await client.aiMessage.create({
            data: this.messageData({
              businessId: input.businessId,
              conversationId: input.conversationId,
              user: input.user,
              role: "ASSISTANT",
              content: input.content,
              mode: input.mode,
              restricted: input.restricted,
              sources: input.sources,
              metadata: input.metadata,
            }),
          })
        : null;

      if (client.aiToolCallLog?.create) {
        await client.aiToolCallLog.create({
          data: {
            businessId: input.businessId,
            conversationId: input.conversationId || null,
            messageId: message?.id || null,
            userId: actorUserId,
            userEmail: input.user.email || null,
            userRole: input.user.role || null,
            toolName: input.toolName,
            input: input.toolInput ?? undefined,
            output: input.toolOutput ?? undefined,
            status: input.toolStatus,
            errorText: input.errorText || null,
            durationMs: input.durationMs || null,
          },
        });
      }

      if (
        input.conversationId &&
        actorUserId &&
        client.aiConversation?.updateMany
      ) {
        await client.aiConversation.updateMany({
          where: {
            id: input.conversationId,
            businessId: input.businessId,
            userId: actorUserId,
          },
          data: { lastMessageAt: new Date() },
        });
      }
      return message;
    };

    try {
      if (typeof this.aiClient.$transaction === "function") {
        return await this.aiClient.$transaction(operation, {
          isolationLevel: "Serializable",
        });
      }
      return await operation(this.aiClient);
    } catch {
      return null;
    }
  }

  async createToolLog(input: {
    businessId: string;
    conversationId?: string | null;
    messageId?: string | null;
    user: SoftzenoAiUser;
    toolName: string;
    input?: unknown;
    output?: unknown;
    status: "SUCCESS" | "DENIED" | "FAILED" | "SKIPPED";
    errorText?: string;
    durationMs?: number;
  }) {
    try {
      if (!this.aiClient.aiToolCallLog?.create) return null;
      return this.aiClient.aiToolCallLog.create({
        data: {
          businessId: input.businessId,
          conversationId: input.conversationId || null,
          messageId: input.messageId || null,
          userId: this.actorUserId(input.user),
          userEmail: input.user.email || null,
          userRole: input.user.role || null,
          toolName: input.toolName,
          input: input.input ?? undefined,
          output: input.output ?? undefined,
          status: input.status,
          errorText: input.errorText || null,
          durationMs: input.durationMs || null,
        },
      });
    } catch {
      return null;
    }
  }

  async createFeedback(input: {
    businessId: string;
    user: SoftzenoAiUser;
    messageId: string;
    type: string;
    note?: string;
  }) {
    try {
      if (!this.aiClient.aiFeedback?.create) return null;
      return this.aiClient.aiFeedback.create({
        data: {
          businessId: input.businessId,
          messageId: input.messageId,
          userId: this.actorUserId(input.user),
          userEmail: input.user.email || null,
          userRole: input.user.role || null,
          type: input.type,
          note: input.note || null,
        },
      });
    } catch {
      return null;
    }
  }

  private actorUserId(user: SoftzenoAiUser) {
    return user.userId || user.id || null;
  }

  private messageData(input: {
    businessId: string;
    conversationId?: string | null;
    user: SoftzenoAiUser;
    role: "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";
    content: string;
    mode?: string;
    restricted?: boolean;
    sources?: unknown;
    metadata?: unknown;
  }) {
    return {
      businessId: input.businessId,
      conversationId: input.conversationId || null,
      userId: this.actorUserId(input.user),
      userEmail: input.user.email || null,
      userRole: input.user.role || null,
      role: input.role,
      content: input.content,
      mode: input.mode || null,
      restricted: Boolean(input.restricted),
      sources: input.sources ?? undefined,
      metadata: input.metadata ?? undefined,
    };
  }
}
