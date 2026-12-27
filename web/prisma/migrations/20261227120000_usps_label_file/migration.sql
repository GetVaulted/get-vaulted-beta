-- Labels bought directly from USPS come back as a file, so the bytes are stored here and served by token.
CREATE TABLE IF NOT EXISTS "UspsLabelFile" (
  "id" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "orderId" TEXT,
  "trackingNumber" TEXT NOT NULL,
  "postageCents" INTEGER NOT NULL,
  "contentType" TEXT NOT NULL,
  "data" BYTEA NOT NULL,
  "receipt" BYTEA,
  "idempotencyKey" TEXT,
  "canceledAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "UspsLabelFile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "UspsLabelFile_token_key" ON "UspsLabelFile"("token");
CREATE INDEX IF NOT EXISTS "UspsLabelFile_orderId_idx" ON "UspsLabelFile"("orderId");
CREATE INDEX IF NOT EXISTS "UspsLabelFile_trackingNumber_idx" ON "UspsLabelFile"("trackingNumber");
