import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from "@nestjs/common";
import { AiChatDto, AiFeedbackDto } from "../dto/ai-chat.dto";
import { AiAuditService } from "./ai-audit.service";
import {
  AiPermissionService,
  SoftzenoAiUser,
} from "./ai-permission.service";
import { AiAgentRuntimeService } from "./ai-agent-runtime.service";
import type { AiRuntimeMode } from "./ai-runtime-types";
import { PlatformModuleKey } from "@prisma/client";
import { SubscriptionPolicyService } from "../../subscriptions/subscription-policy.service";

@Injectable()
export class AiService {
  constructor(
    private readonly permissions: AiPermissionService,
    private readonly audit: AiAuditService,
    private readonly runtime: AiAgentRuntimeService,
    private readonly subscriptionPolicy: SubscriptionPolicyService,
  ) {}

  private normalizeMessage(message: unknown) {
    return String(message || "")
      .replace(/\s+/g, " ")
      .trim();
  }

  private titleFromMessage(message: string) {
    return message.length <= 80 ? message : `${message.slice(0, 77)}...`;
  }

  async chat(dto: AiChatDto, user: SoftzenoAiUser) {
    const message = this.normalizeMessage(dto.message);
    if (!message) {
      throw new BadRequestException("Message is required.");
    }

    if (!this.permissions.canUseAssistant(user)) {
      throw new ForbiddenException("You do not have access to Softzeno AI.");
    }

    const businessId = user.businessId;
    if (!businessId) {
      throw new ForbiddenException(
        "Softzeno AI requires a business-scoped user session.",
      );
    }

    await this.subscriptionPolicy.assertModuleEntitled(
      businessId,
      PlatformModuleKey.AI_ASSISTANT,
    );

    const pageContext = dto.pageContextV2?.pageId || dto.pageContext;
    const conversation = await this.audit.createConversation({
      businessId,
      user,
      pageContext,
      conversationId: dto.conversationId,
      title: this.titleFromMessage(message),
    });

    if (dto.conversationId && !conversation) {
      throw new ForbiddenException(
        "This AI conversation is not available to the current user.",
      );
    }

    const conversationId = conversation?.id || null;
    if (!conversationId) {
      throw new BadRequestException(
        "Softzeno AI could not create a conversation safely.",
      );
    }

    await this.audit.createMessage({
      businessId,
      conversationId,
      user,
      role: "USER",
      content: message,
      mode: "USER",
    });

    const startedAt = Date.now();
    const requestTimestamp = new Date(startedAt).toISOString();
    try {
      const runtimeAnswer = await this.runtime.handle({
        message,
        user,
        businessId,
        conversationId,
        pageContext: dto.pageContext,
        pageContextV2: dto.pageContextV2 || null,
        requestTimestamp,
        timezone: "Asia/Kathmandu",
      });

      const saved = await this.audit.finalizeAssistantTurn({
        businessId,
        conversationId,
        user,
        content: runtimeAnswer.answer,
        mode: runtimeAnswer.mode,
        restricted: runtimeAnswer.restricted,
        sources: runtimeAnswer.sources,
        metadata: runtimeAnswer.metadata,
        toolName: runtimeAnswer.toolLogName,
        toolInput: {
          message,
          pageContext: pageContext || null,
        },
        toolOutput: runtimeAnswer.rawToolOutput ?? runtimeAnswer.metadata,
        toolStatus: runtimeAnswer.toolLogStatus,
        errorText: runtimeAnswer.errorText,
        durationMs: Date.now() - startedAt,
      });

      return {
        answer: runtimeAnswer.answer,
        mode: runtimeAnswer.mode as AiRuntimeMode,
        restricted: runtimeAnswer.restricted,
        conversationId,
        messageId: saved?.id || null,
        sources: runtimeAnswer.sources,
        suggestedQuestions: runtimeAnswer.suggestedQuestions,
      };
    } catch (error) {
      const answer = [
        "Softzeno AI could not complete that request safely.",
        "",
        "Please try again with a shorter question, or ask about one clear item such as table status, bill, stock, cash, menu, or reports.",
      ].join("\n");
      const errorText = error instanceof Error ? error.message : String(error);

      const saved = await this.audit.finalizeAssistantTurn({
        businessId,
        conversationId,
        user,
        content: answer,
        mode: "SAFETY",
        restricted: true,
        sources: [{ tool: "ai-runtime-error", source: "safe-fallback" }],
        metadata: {
          aiRuntime: {
            version: "v12.1-canonical-bridge",
            error: errorText,
          },
        },
        toolName: "ai_runtime_error",
        toolInput: { message, pageContext: pageContext || null },
        toolOutput: null,
        toolStatus: "FAILED",
        errorText,
        durationMs: Date.now() - startedAt,
      });

      return {
        answer,
        mode: "SAFETY" as AiRuntimeMode,
        restricted: true,
        conversationId,
        messageId: saved?.id || null,
        sources: [{ tool: "ai-runtime-error", source: "safe-fallback" }],
        suggestedQuestions: [],
      };
    }
  }

  async feedback(dto: AiFeedbackDto, user: SoftzenoAiUser) {
    if (!user.businessId) {
      throw new ForbiddenException(
        "Softzeno AI feedback requires a business-scoped user session.",
      );
    }
    if (!dto.messageId || !dto.type) {
      throw new BadRequestException("messageId and type are required.");
    }

    await this.subscriptionPolicy.assertModuleEntitled(
      user.businessId,
      PlatformModuleKey.AI_ASSISTANT,
    );

    await this.audit.createFeedback({
      businessId: user.businessId,
      user,
      messageId: dto.messageId,
      type: dto.type,
      note: dto.note,
    });

    return { ok: true };
  }
}
