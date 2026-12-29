-- Surprise Set host tools: take a drawn unit out for a buyer (back into the pool), spin a purchase again,
-- and edit the items still in a live set. The purchase keeps its payment; only the drawn unit moves.
ALTER TABLE "LiveItemVariantPurchase" ADD COLUMN IF NOT EXISTS "revealReturnedAt" TIMESTAMP(3);
ALTER TABLE "LiveItemVariantPurchase" ADD COLUMN IF NOT EXISTS "revealReturnedLabel" TEXT;
ALTER TABLE "LiveItemVariantPurchase" ADD COLUMN IF NOT EXISTS "revealRespinCount" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "SurpriseSetAdjustment" (
  "id" TEXT NOT NULL,
  "liveRoomId" TEXT NOT NULL,
  "liveRoomItemId" TEXT NOT NULL,
  "purchaseId" TEXT,
  "kind" TEXT NOT NULL,
  "previousLabel" TEXT,
  "newLabel" TEXT,
  "actorUserId" TEXT NOT NULL,
  "detail" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SurpriseSetAdjustment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "SurpriseSetAdjustment_liveRoomId_createdAt_idx" ON "SurpriseSetAdjustment"("liveRoomId", "createdAt");
CREATE INDEX IF NOT EXISTS "SurpriseSetAdjustment_purchaseId_idx" ON "SurpriseSetAdjustment"("purchaseId");
