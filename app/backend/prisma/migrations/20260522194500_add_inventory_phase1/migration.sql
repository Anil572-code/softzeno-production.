-- CreateEnum
CREATE TYPE "InventorySection" AS ENUM ('Kitchen', 'Bar', 'Store', 'General');

-- CreateTable
CREATE TABLE "InventoryCategory" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "section" "InventorySection",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryItemType" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "section" "InventorySection",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryItemType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryLocation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "section" "InventorySection",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventorySupplier" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "email" TEXT,
    "address" TEXT,
    "note" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventorySupplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryItem" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "categoryId" TEXT,
    "itemTypeId" TEXT,
    "locationId" TEXT,
    "supplierId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "section" "InventorySection" NOT NULL DEFAULT 'General',
    "unit" TEXT NOT NULL DEFAULT 'pcs',
    "currentStock" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "lowStockLimit" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "costPrice" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "expiryTracking" BOOLEAN NOT NULL DEFAULT false,
    "batchTracking" BOOLEAN NOT NULL DEFAULT false,
    "imageUrl" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isTrashed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryStockBatch" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "supplierId" TEXT,
    "locationId" TEXT,
    "batchNo" TEXT,
    "quantityIn" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "quantityRemaining" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "totalCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "expiryDate" TIMESTAMP(3),
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryStockBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryStockMovement" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "batchId" TEXT,
    "actionType" TEXT NOT NULL,
    "quantity" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "totalCost" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "stockBefore" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "stockAfter" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "reasonId" TEXT,
    "note" TEXT,
    "referenceType" TEXT,
    "referenceId" TEXT,
    "performedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryStockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryStockActionReason" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "actionType" TEXT NOT NULL,
    "description" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryStockActionReason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryRecipeIngredient" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantity" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL,
    "wastePercent" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryRecipeIngredient_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InventoryCategory_businessId_idx" ON "InventoryCategory"("businessId");

-- CreateIndex
CREATE INDEX "InventoryCategory_section_idx" ON "InventoryCategory"("section");

-- CreateIndex
CREATE INDEX "InventoryCategory_isActive_idx" ON "InventoryCategory"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryCategory_businessId_name_key" ON "InventoryCategory"("businessId", "name");

-- CreateIndex
CREATE INDEX "InventoryItemType_businessId_idx" ON "InventoryItemType"("businessId");

-- CreateIndex
CREATE INDEX "InventoryItemType_section_idx" ON "InventoryItemType"("section");

-- CreateIndex
CREATE INDEX "InventoryItemType_isActive_idx" ON "InventoryItemType"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryItemType_businessId_name_key" ON "InventoryItemType"("businessId", "name");

-- CreateIndex
CREATE INDEX "InventoryLocation_businessId_idx" ON "InventoryLocation"("businessId");

-- CreateIndex
CREATE INDEX "InventoryLocation_section_idx" ON "InventoryLocation"("section");

-- CreateIndex
CREATE INDEX "InventoryLocation_isActive_idx" ON "InventoryLocation"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryLocation_businessId_name_key" ON "InventoryLocation"("businessId", "name");

-- CreateIndex
CREATE INDEX "InventorySupplier_businessId_idx" ON "InventorySupplier"("businessId");

-- CreateIndex
CREATE INDEX "InventorySupplier_isActive_idx" ON "InventorySupplier"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InventorySupplier_businessId_name_key" ON "InventorySupplier"("businessId", "name");

-- CreateIndex
CREATE INDEX "InventoryItem_businessId_idx" ON "InventoryItem"("businessId");

-- CreateIndex
CREATE INDEX "InventoryItem_categoryId_idx" ON "InventoryItem"("categoryId");

-- CreateIndex
CREATE INDEX "InventoryItem_itemTypeId_idx" ON "InventoryItem"("itemTypeId");

-- CreateIndex
CREATE INDEX "InventoryItem_locationId_idx" ON "InventoryItem"("locationId");

-- CreateIndex
CREATE INDEX "InventoryItem_supplierId_idx" ON "InventoryItem"("supplierId");

-- CreateIndex
CREATE INDEX "InventoryItem_section_idx" ON "InventoryItem"("section");

-- CreateIndex
CREATE INDEX "InventoryItem_isActive_idx" ON "InventoryItem"("isActive");

-- CreateIndex
CREATE INDEX "InventoryItem_isTrashed_idx" ON "InventoryItem"("isTrashed");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryItem_businessId_name_key" ON "InventoryItem"("businessId", "name");

-- CreateIndex
CREATE INDEX "InventoryStockBatch_businessId_idx" ON "InventoryStockBatch"("businessId");

-- CreateIndex
CREATE INDEX "InventoryStockBatch_itemId_idx" ON "InventoryStockBatch"("itemId");

-- CreateIndex
CREATE INDEX "InventoryStockBatch_supplierId_idx" ON "InventoryStockBatch"("supplierId");

-- CreateIndex
CREATE INDEX "InventoryStockBatch_locationId_idx" ON "InventoryStockBatch"("locationId");

-- CreateIndex
CREATE INDEX "InventoryStockBatch_batchNo_idx" ON "InventoryStockBatch"("batchNo");

-- CreateIndex
CREATE INDEX "InventoryStockBatch_expiryDate_idx" ON "InventoryStockBatch"("expiryDate");

-- CreateIndex
CREATE INDEX "InventoryStockMovement_businessId_idx" ON "InventoryStockMovement"("businessId");

-- CreateIndex
CREATE INDEX "InventoryStockMovement_itemId_idx" ON "InventoryStockMovement"("itemId");

-- CreateIndex
CREATE INDEX "InventoryStockMovement_batchId_idx" ON "InventoryStockMovement"("batchId");

-- CreateIndex
CREATE INDEX "InventoryStockMovement_actionType_idx" ON "InventoryStockMovement"("actionType");

-- CreateIndex
CREATE INDEX "InventoryStockMovement_reasonId_idx" ON "InventoryStockMovement"("reasonId");

-- CreateIndex
CREATE INDEX "InventoryStockMovement_createdAt_idx" ON "InventoryStockMovement"("createdAt");

-- CreateIndex
CREATE INDEX "InventoryStockActionReason_businessId_idx" ON "InventoryStockActionReason"("businessId");

-- CreateIndex
CREATE INDEX "InventoryStockActionReason_actionType_idx" ON "InventoryStockActionReason"("actionType");

-- CreateIndex
CREATE INDEX "InventoryStockActionReason_isActive_idx" ON "InventoryStockActionReason"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryStockActionReason_businessId_name_key" ON "InventoryStockActionReason"("businessId", "name");

-- CreateIndex
CREATE INDEX "InventoryRecipeIngredient_businessId_idx" ON "InventoryRecipeIngredient"("businessId");

-- CreateIndex
CREATE INDEX "InventoryRecipeIngredient_menuItemId_idx" ON "InventoryRecipeIngredient"("menuItemId");

-- CreateIndex
CREATE INDEX "InventoryRecipeIngredient_inventoryItemId_idx" ON "InventoryRecipeIngredient"("inventoryItemId");

-- CreateIndex
CREATE INDEX "InventoryRecipeIngredient_isActive_idx" ON "InventoryRecipeIngredient"("isActive");

-- CreateIndex
CREATE UNIQUE INDEX "InventoryRecipeIngredient_businessId_menuItemId_inventoryIt_key" ON "InventoryRecipeIngredient"("businessId", "menuItemId", "inventoryItemId");

-- AddForeignKey
ALTER TABLE "InventoryCategory" ADD CONSTRAINT "InventoryCategory_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItemType" ADD CONSTRAINT "InventoryItemType_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryLocation" ADD CONSTRAINT "InventoryLocation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventorySupplier" ADD CONSTRAINT "InventorySupplier_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "InventoryCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_itemTypeId_fkey" FOREIGN KEY ("itemTypeId") REFERENCES "InventoryItemType"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "InventoryLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryItem" ADD CONSTRAINT "InventoryItem_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "InventorySupplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockBatch" ADD CONSTRAINT "InventoryStockBatch_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockBatch" ADD CONSTRAINT "InventoryStockBatch_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockBatch" ADD CONSTRAINT "InventoryStockBatch_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "InventorySupplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockBatch" ADD CONSTRAINT "InventoryStockBatch_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "InventoryLocation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockMovement" ADD CONSTRAINT "InventoryStockMovement_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockMovement" ADD CONSTRAINT "InventoryStockMovement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockMovement" ADD CONSTRAINT "InventoryStockMovement_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "InventoryStockBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockMovement" ADD CONSTRAINT "InventoryStockMovement_reasonId_fkey" FOREIGN KEY ("reasonId") REFERENCES "InventoryStockActionReason"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryStockActionReason" ADD CONSTRAINT "InventoryStockActionReason_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryRecipeIngredient" ADD CONSTRAINT "InventoryRecipeIngredient_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryRecipeIngredient" ADD CONSTRAINT "InventoryRecipeIngredient_menuItemId_fkey" FOREIGN KEY ("menuItemId") REFERENCES "MenuItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventoryRecipeIngredient" ADD CONSTRAINT "InventoryRecipeIngredient_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
