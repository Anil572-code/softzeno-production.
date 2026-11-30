-- Lane-D R5C2: explicit POS-native room order origin and immutable room/stay association.
-- No order/folio/payment/stock data is changed by this migration.
ALTER TABLE "Order" ADD COLUMN "orderOrigin" TEXT NOT NULL DEFAULT 'POS';
CREATE INDEX "Order_businessId_orderOrigin_idx" ON "Order"("businessId", "orderOrigin");
CREATE TABLE "AccommodationRoomPosOrder" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "unitId" TEXT NOT NULL,
  "reservationId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "requestKey" TEXT NOT NULL,
  "requestSignature" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AccommodationRoomPosOrder_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AccommodationRoomPosOrder_orderId_key" ON "AccommodationRoomPosOrder"("orderId");
CREATE UNIQUE INDEX "AccommodationRoomPosOrder_businessId_requestKey_key" ON "AccommodationRoomPosOrder"("businessId", "requestKey");
CREATE INDEX "AccRoomPos_business_room_time_idx" ON "AccommodationRoomPosOrder"("businessId", "propertyId", "unitId", "createdAt");
CREATE INDEX "AccommodationRoomPosOrder_businessId_reservationId_idx" ON "AccommodationRoomPosOrder"("businessId", "reservationId");
ALTER TABLE "AccommodationRoomPosOrder" ADD CONSTRAINT "AccommodationRoomPosOrder_property_fkey"
 FOREIGN KEY ("propertyId", "businessId") REFERENCES "AccommodationProperty"("id", "businessId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationRoomPosOrder" ADD CONSTRAINT "AccommodationRoomPosOrder_unit_fkey"
 FOREIGN KEY ("unitId", "businessId", "propertyId") REFERENCES "AccommodationUnit"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationRoomPosOrder" ADD CONSTRAINT "AccommodationRoomPosOrder_reservation_fkey"
 FOREIGN KEY ("reservationId", "businessId", "propertyId") REFERENCES "AccommodationReservation"("id", "businessId", "propertyId") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "AccommodationRoomPosOrder" ADD CONSTRAINT "AccommodationRoomPosOrder_order_fkey"
 FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
