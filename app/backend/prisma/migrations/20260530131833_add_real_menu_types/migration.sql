-- AlterTable
ALTER TABLE "MenuItem" ADD COLUMN     "typeId" TEXT;

-- CreateTable
CREATE TABLE "MenuType" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MenuType_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MenuType_businessId_idx" ON "MenuType"("businessId");

-- CreateIndex
CREATE INDEX "MenuType_categoryId_idx" ON "MenuType"("categoryId");

-- CreateIndex
CREATE INDEX "MenuType_isActive_idx" ON "MenuType"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "MenuType_businessId_categoryId_name_key" ON "MenuType"("businessId", "categoryId", "name");

-- CreateIndex
CREATE INDEX "MenuItem_typeId_idx" ON "MenuItem"("typeId");

-- AddForeignKey
ALTER TABLE "MenuItem" ADD CONSTRAINT "MenuItem_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "MenuType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuType" ADD CONSTRAINT "MenuType_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MenuType" ADD CONSTRAINT "MenuType_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "MenuCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
