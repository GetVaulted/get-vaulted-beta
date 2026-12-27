-- Lets the USPS tracking sync rotate through labels and stop polling finished ones.
ALTER TABLE "UspsLabelFile" ADD COLUMN IF NOT EXISTS "trackingCheckedAt" TIMESTAMP(3);
ALTER TABLE "UspsLabelFile" ADD COLUMN IF NOT EXISTS "lastTrackingStatus" TEXT;
ALTER TABLE "UspsLabelFile" ADD COLUMN IF NOT EXISTS "trackingDone" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS "UspsLabelFile_trackingDone_trackingCheckedAt_idx" ON "UspsLabelFile"("trackingDone", "trackingCheckedAt");
