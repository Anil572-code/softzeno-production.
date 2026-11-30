-- QR-M1 DRAFT ONLY. Requires Lane-A shared-schema coordination and isolated test DB validation.
CREATE TABLE "MenuQrPublication" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "publicId" VARCHAR(24) NOT NULL,
  "isPublished" BOOLEAN NOT NULL DEFAULT false,
  "publishedAt" TIMESTAMP(3),
  "publishedByUserId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MenuQrPublication_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MenuQrPublication_outletId_key" ON "MenuQrPublication"("outletId");
CREATE UNIQUE INDEX "MenuQrPublication_publicId_key" ON "MenuQrPublication"("publicId");
CREATE INDEX "MenuQrPublication_businessId_isPublished_idx" ON "MenuQrPublication"("businessId","isPublished");
ALTER TABLE "MenuQrPublication" ADD CONSTRAINT "MenuQrPublication_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MenuQrPublication" ADD CONSTRAINT "MenuQrPublication_outletId_fkey"
  FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MenuQrPublicationEvent" (
  "id" TEXT NOT NULL,
  "publicationId" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "actorUserId" TEXT,
  "action" VARCHAR(20) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MenuQrPublicationEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MenuQrPublicationEvent_businessId_outletId_createdAt_idx"
  ON "MenuQrPublicationEvent"("businessId","outletId","createdAt");
ALTER TABLE "MenuQrPublicationEvent" ADD CONSTRAINT "MenuQrPublicationEvent_publicationId_fkey"
  FOREIGN KEY ("publicationId") REFERENCES "MenuQrPublication"("id") ON DELETE CASCADE ON UPDATE CASCADE;
