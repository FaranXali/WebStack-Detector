-- DropIndex
DROP INDEX "Scan_guestId_idx";

-- CreateIndex
CREATE INDEX "Scan_guestId_createdAt_idx" ON "Scan"("guestId", "createdAt");
