-- DropForeignKey
ALTER TABLE "OrderItem" DROP CONSTRAINT "OrderItem_menuItemId_fkey";

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN     "customCategoryName" TEXT,
ADD COLUMN     "customCreatedByUserId" TEXT,
ADD COLUMN     "customDepartmentName" TEXT,
ADD COLUMN     "customName" TEXT,
ADD COLUMN     "customReason" TEXT,
ADD COLUMN     "customTicketType" "ProductionTicketType",
ALTER COLUMN "menuItemId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "OrderItem_customTicketType_idx" ON "OrderItem"("customTicketType");

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
