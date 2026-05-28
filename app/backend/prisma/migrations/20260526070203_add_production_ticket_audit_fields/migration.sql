-- AlterEnum
ALTER TYPE "ProductionTicketStatus" ADD VALUE 'IN_PROGRESS';

-- AlterTable
ALTER TABLE "ProductionTicket" ADD COLUMN     "cancelReason" TEXT,
ADD COLUMN     "cancelledByUserId" TEXT,
ADD COLUMN     "completedByUserId" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "startedByUserId" TEXT;
