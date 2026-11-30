-- CreateEnum
CREATE TYPE "AiConversationStatus" AS ENUM ('OPEN', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "AiMessageRole" AS ENUM ('USER', 'ASSISTANT', 'SYSTEM', 'TOOL');

-- CreateEnum
CREATE TYPE "AiToolCallStatus" AS ENUM ('SUCCESS', 'DENIED', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "AiFeedbackType" AS ENUM ('HELPFUL', 'NOT_HELPFUL', 'WRONG_DATA', 'UNSAFE', 'OTHER');

-- CreateEnum
CREATE TYPE "AiKnowledgeStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- AlterEnum
ALTER TYPE "PlatformModuleKey" ADD VALUE 'AI_ASSISTANT';

-- CreateTable
CREATE TABLE "AiConversation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "userId" TEXT,
    "userEmail" TEXT,
    "userRole" TEXT,
    "title" TEXT NOT NULL,
    "pageContext" TEXT,
    "status" "AiConversationStatus" NOT NULL DEFAULT 'OPEN',
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiConversation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiMessage" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "conversationId" TEXT,
    "userId" TEXT,
    "userEmail" TEXT,
    "userRole" TEXT,
    "role" "AiMessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "mode" TEXT,
    "restricted" BOOLEAN NOT NULL DEFAULT false,
    "sources" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiToolCallLog" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "conversationId" TEXT,
    "messageId" TEXT,
    "userId" TEXT,
    "userEmail" TEXT,
    "userRole" TEXT,
    "toolName" TEXT NOT NULL,
    "input" JSONB,
    "output" JSONB,
    "status" "AiToolCallStatus" NOT NULL,
    "errorText" TEXT,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiToolCallLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiFeedback" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "userId" TEXT,
    "userEmail" TEXT,
    "userRole" TEXT,
    "type" "AiFeedbackType" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiFeedback_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiKnowledgeDocument" (
    "id" TEXT NOT NULL,
    "businessId" TEXT,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "moduleKey" TEXT NOT NULL,
    "sourceType" TEXT NOT NULL DEFAULT 'SOFTZENO_DOC',
    "status" "AiKnowledgeStatus" NOT NULL DEFAULT 'ACTIVE',
    "contentHash" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiKnowledgeDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiKnowledgeChunk" (
    "id" TEXT NOT NULL,
    "businessId" TEXT,
    "documentId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "title" TEXT,
    "content" TEXT NOT NULL,
    "tokenCount" INTEGER,
    "embedding" JSONB,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AiKnowledgeChunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiConversation_businessId_idx" ON "AiConversation"("businessId");

-- CreateIndex
CREATE INDEX "AiConversation_userId_idx" ON "AiConversation"("userId");

-- CreateIndex
CREATE INDEX "AiConversation_status_idx" ON "AiConversation"("status");

-- CreateIndex
CREATE INDEX "AiConversation_lastMessageAt_idx" ON "AiConversation"("lastMessageAt");

-- CreateIndex
CREATE INDEX "AiConversation_createdAt_idx" ON "AiConversation"("createdAt");

-- CreateIndex
CREATE INDEX "AiMessage_businessId_idx" ON "AiMessage"("businessId");

-- CreateIndex
CREATE INDEX "AiMessage_conversationId_idx" ON "AiMessage"("conversationId");

-- CreateIndex
CREATE INDEX "AiMessage_userId_idx" ON "AiMessage"("userId");

-- CreateIndex
CREATE INDEX "AiMessage_role_idx" ON "AiMessage"("role");

-- CreateIndex
CREATE INDEX "AiMessage_restricted_idx" ON "AiMessage"("restricted");

-- CreateIndex
CREATE INDEX "AiMessage_createdAt_idx" ON "AiMessage"("createdAt");

-- CreateIndex
CREATE INDEX "AiToolCallLog_businessId_idx" ON "AiToolCallLog"("businessId");

-- CreateIndex
CREATE INDEX "AiToolCallLog_conversationId_idx" ON "AiToolCallLog"("conversationId");

-- CreateIndex
CREATE INDEX "AiToolCallLog_messageId_idx" ON "AiToolCallLog"("messageId");

-- CreateIndex
CREATE INDEX "AiToolCallLog_userId_idx" ON "AiToolCallLog"("userId");

-- CreateIndex
CREATE INDEX "AiToolCallLog_toolName_idx" ON "AiToolCallLog"("toolName");

-- CreateIndex
CREATE INDEX "AiToolCallLog_status_idx" ON "AiToolCallLog"("status");

-- CreateIndex
CREATE INDEX "AiToolCallLog_createdAt_idx" ON "AiToolCallLog"("createdAt");

-- CreateIndex
CREATE INDEX "AiFeedback_businessId_idx" ON "AiFeedback"("businessId");

-- CreateIndex
CREATE INDEX "AiFeedback_messageId_idx" ON "AiFeedback"("messageId");

-- CreateIndex
CREATE INDEX "AiFeedback_userId_idx" ON "AiFeedback"("userId");

-- CreateIndex
CREATE INDEX "AiFeedback_type_idx" ON "AiFeedback"("type");

-- CreateIndex
CREATE INDEX "AiFeedback_createdAt_idx" ON "AiFeedback"("createdAt");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocument_businessId_idx" ON "AiKnowledgeDocument"("businessId");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocument_moduleKey_idx" ON "AiKnowledgeDocument"("moduleKey");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocument_status_idx" ON "AiKnowledgeDocument"("status");

-- CreateIndex
CREATE INDEX "AiKnowledgeDocument_updatedAt_idx" ON "AiKnowledgeDocument"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiKnowledgeDocument_businessId_slug_key" ON "AiKnowledgeDocument"("businessId", "slug");

-- CreateIndex
CREATE INDEX "AiKnowledgeChunk_businessId_idx" ON "AiKnowledgeChunk"("businessId");

-- CreateIndex
CREATE INDEX "AiKnowledgeChunk_documentId_idx" ON "AiKnowledgeChunk"("documentId");

-- CreateIndex
CREATE INDEX "AiKnowledgeChunk_chunkIndex_idx" ON "AiKnowledgeChunk"("chunkIndex");

-- CreateIndex
CREATE INDEX "AiKnowledgeChunk_updatedAt_idx" ON "AiKnowledgeChunk"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "AiKnowledgeChunk_documentId_chunkIndex_key" ON "AiKnowledgeChunk"("documentId", "chunkIndex");

-- AddForeignKey
ALTER TABLE "AiMessage" ADD CONSTRAINT "AiMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiToolCallLog" ADD CONSTRAINT "AiToolCallLog_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "AiConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiToolCallLog" ADD CONSTRAINT "AiToolCallLog_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "AiMessage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiFeedback" ADD CONSTRAINT "AiFeedback_messageId_fkey" FOREIGN KEY ("messageId") REFERENCES "AiMessage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiKnowledgeChunk" ADD CONSTRAINT "AiKnowledgeChunk_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "AiKnowledgeDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;
