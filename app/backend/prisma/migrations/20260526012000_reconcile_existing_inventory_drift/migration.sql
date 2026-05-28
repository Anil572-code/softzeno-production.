-- CreateEnum
CREATE TYPE "public"."InventoryReservationStatus" AS ENUM ('DRAFT', 'RELEASED', 'CONSUMED', 'CANCELLED');

-- AlterTable
ALTER TABLE "public"."RestaurantTable" ADD COLUMN     "opacity" DOUBLE PRECISION NOT NULL DEFAULT 100;

-- CreateTable
CREATE TABLE "public"."InventoryStockReservation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "menuItemId" TEXT NOT NULL,
    "inventoryItemId" TEXT NOT NULL,
    "quantity" DECIMAL(65,30) NOT NULL DEFAULT 0,
    "unit" TEXT NOT NULL,
    "status" "public"."InventoryReservationStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "consumedMovementId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "releasedAt" TIMESTAMP(3),

    CONSTRAINT "InventoryStockReservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."InventoryUnit" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "description" TEXT,
    "section" "public"."InventorySection",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryUnit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."TableReservation" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "tableId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT,
    "guests" INTEGER NOT NULL,
    "reservedAt" TIMESTAMP(3) NOT NULL,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "seatedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TableReservation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InventoryStockReservation_businessId_idx" ON "public"."InventoryStockReservation"("businessId" ASC);

-- CreateIndex
CREATE INDEX "InventoryStockReservation_createdAt_idx" ON "public"."InventoryStockReservation"("createdAt" ASC);

-- CreateIndex
CREATE INDEX "InventoryStockReservation_inventoryItemId_idx" ON "public"."InventoryStockReservation"("inventoryItemId" ASC);

-- CreateIndex
CREATE INDEX "InventoryStockReservation_menuItemId_idx" ON "public"."InventoryStockReservation"("menuItemId" ASC);

-- CreateIndex
CREATE INDEX "InventoryStockReservation_orderId_idx" ON "public"."InventoryStockReservation"("orderId" ASC);

-- CreateIndex
CREATE INDEX "InventoryStockReservation_orderItemId_idx" ON "public"."InventoryStockReservation"("orderItemId" ASC);

-- CreateIndex
CREATE INDEX "InventoryStockReservation_status_idx" ON "public"."InventoryStockReservation"("status" ASC);

-- CreateIndex
CREATE INDEX "InventoryUnit_businessId_idx" ON "public"."InventoryUnit"("businessId" ASC);

-- CreateIndex
CREATE UNIQUE INDEX "InventoryUnit_businessId_value_key" ON "public"."InventoryUnit"("businessId" ASC, "value" ASC);

-- CreateIndex
CREATE INDEX "InventoryUnit_isActive_idx" ON "public"."InventoryUnit"("isActive" ASC);

-- CreateIndex
CREATE INDEX "InventoryUnit_section_idx" ON "public"."InventoryUnit"("section" ASC);

-- CreateIndex
CREATE INDEX "TableReservation_businessId_idx" ON "public"."TableReservation"("businessId" ASC);

-- CreateIndex
CREATE INDEX "TableReservation_reservedAt_idx" ON "public"."TableReservation"("reservedAt" ASC);

-- CreateIndex
CREATE INDEX "TableReservation_status_idx" ON "public"."TableReservation"("status" ASC);

-- CreateIndex
CREATE INDEX "TableReservation_tableId_idx" ON "public"."TableReservation"("tableId" ASC);

-- AddForeignKey
ALTER TABLE "public"."InventoryUnit" ADD CONSTRAINT "InventoryUnit_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."TableReservation" ADD CONSTRAINT "TableReservation_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "public"."Business"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."TableReservation" ADD CONSTRAINT "TableReservation_tableId_fkey" FOREIGN KEY ("tableId") REFERENCES "public"."RestaurantTable"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
