-- Surprise Set Stash / Pass / Trade prompt. After a buyer's spin the seller answers a prompt:
--   Stash = keep the result, Pass = spin again (earlier results are held aside), Trade = hand back 2 for 1 new spin.
-- revealDecidedAt is NULL while the prompt is open; revealHeldLabels holds results passed on while it is open.
ALTER TABLE "LiveItemVariantPurchase" ADD COLUMN IF NOT EXISTS "revealDecidedAt" TIMESTAMP(3);
ALTER TABLE "LiveItemVariantPurchase" ADD COLUMN IF NOT EXISTS "revealHeldLabels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Every spin that already exists counts as answered, so no old spin pops up a prompt.
UPDATE "LiveItemVariantPurchase"
SET "revealDecidedAt" = COALESCE("paidAt", "createdAt")
WHERE "revealDecidedAt" IS NULL;
