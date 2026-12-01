-- AlterTable
ALTER TABLE "Scan" ADD COLUMN     "error" TEXT,
ADD COLUMN     "errorCode" TEXT,
ADD COLUMN     "metadata" JSONB;
