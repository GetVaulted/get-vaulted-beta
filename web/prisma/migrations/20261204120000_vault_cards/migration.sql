-- My Vault: collectors scan cards into a personal collection; values refresh from recent completed sales.
CREATE TABLE IF NOT EXISTS "VaultCard" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "cardsightCardId" TEXT NOT NULL,
  "cardsightSetId" TEXT,
  "segment" TEXT,
  "name" TEXT NOT NULL,
  "setName" TEXT,
  "releaseName" TEXT,
  "year" TEXT,
  "manufacturer" TEXT,
  "cardNumber" TEXT,
  "parallelId" TEXT,
  "parallelName" TEXT,
  "gradeCompany" TEXT,
  "gradeValue" TEXT,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "purchasePriceUsd" DOUBLE PRECISION,
  "notes" TEXT,
  "confidence" TEXT,
  "lastValueUsd" DOUBLE PRECISION,
  "lastValueLowUsd" DOUBLE PRECISION,
  "lastValueHighUsd" DOUBLE PRECISION,
  "lastValueSampleCount" INTEGER NOT NULL DEFAULT 0,
  "lastSaleAt" TIMESTAMP(3),
  "lastValueAt" TIMESTAMP(3),
  "lastCheckedAt" TIMESTAMP(3),
  "valueStatus" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VaultCard_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VaultCard_userId_createdAt_idx" ON "VaultCard"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "VaultCard_lastCheckedAt_idx" ON "VaultCard"("lastCheckedAt");

DO $$ BEGIN
  ALTER TABLE "VaultCard" ADD CONSTRAINT "VaultCard_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- One row per scan attempt, so a per-user daily cap protects the CardSight call budget.
CREATE TABLE IF NOT EXISTS "VaultScanLog" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "identifiedCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VaultScanLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VaultScanLog_userId_createdAt_idx" ON "VaultScanLog"("userId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "VaultScanLog" ADD CONSTRAINT "VaultScanLog_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Server-only tables: RLS on with no policies, so only the Prisma connection can read or write them.
ALTER TABLE "VaultCard" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VaultScanLog" ENABLE ROW LEVEL SECURITY;
