import { Type } from "class-transformer";
import {
  IsIn,
  IsOptional,
  IsString,
  MinLength,
  ValidateNested,
} from "class-validator";
import {
  SOFTZENO_AI_TRUSTED_PAGE_IDS,
  type AiTrustedPageId,
} from "../services/ai-canonical-plan.types";
export type SoftzenoAiPageContext =
  | "dashboard"
  | "pos"
  | "operations"
  | "tables"
  | "menu"
  | "inventory"
  | "ledger"
  | "payments"
  | "bill-archive"
  | "ird"
  | "reports"
  | "settings"
  | "unknown";
const SOFTZENO_AI_FEEDBACK_TYPES = [
  "HELPFUL",
  "NOT_HELPFUL",
  "WRONG_DATA",
  "UNSAFE",
  "OTHER",
] as const;
export class AiTrustedPageContextDto {
  /**
   * Validated client navigation hint only. Authentication, actor, business,
   * outlet, terminal, role, and permissions remain server-derived.
   */
  @IsIn(SOFTZENO_AI_TRUSTED_PAGE_IDS)
  readonly pageId!: AiTrustedPageId;
}
export class AiChatDto {
  @IsString({ message: "Message is required." })
  @MinLength(1, { message: "Message is required." })
  message!: string;
  @IsOptional()
  @IsString()
  pageContext?: SoftzenoAiPageContext | string;
  @IsOptional()
  @ValidateNested()
  @Type(() => AiTrustedPageContextDto)
  readonly pageContextV2?: AiTrustedPageContextDto;
  @IsOptional()
  @IsString()
  conversationId?: string;
}
export class AiFeedbackDto {
  @IsString({ message: "messageId is required." })
  @MinLength(1, { message: "messageId is required." })
  messageId!: string;
  @IsIn(SOFTZENO_AI_FEEDBACK_TYPES)
  type!: "HELPFUL" | "NOT_HELPFUL" | "WRONG_DATA" | "UNSAFE" | "OTHER";
  @IsOptional()
  @IsString()
  note?: string;
}
