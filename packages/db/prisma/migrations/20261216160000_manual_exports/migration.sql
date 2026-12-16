-- 2026.12.16 - Gravação manual (trechos protegidos) e exportações

-- AlterTable
ALTER TABLE "segments" ADD COLUMN "keep" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "exports" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER,
    "camera_ids" TEXT NOT NULL,
    "start_at" DATETIME NOT NULL,
    "end_at" DATETIME NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "message" TEXT,
    "file" TEXT,
    "file_name" TEXT,
    "size_bytes" INTEGER,
    "from_manual" BOOLEAN NOT NULL DEFAULT false,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" DATETIME,
    "expires_at" DATETIME
);

-- CreateIndex
CREATE INDEX "segments_keep_idx" ON "segments"("keep");

-- CreateIndex
CREATE INDEX "exports_status_idx" ON "exports"("status");

-- CreateIndex
CREATE INDEX "exports_user_id_idx" ON "exports"("user_id");
