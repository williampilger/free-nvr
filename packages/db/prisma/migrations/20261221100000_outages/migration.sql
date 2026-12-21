-- 2026.12.21 - Quedas: períodos em que a câmera ficou sem imagem ou o gravador esteve parado
CREATE TABLE "outages" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "camera_id" INTEGER,
    "kind" TEXT NOT NULL DEFAULT 'camera',
    "start_at" DATETIME NOT NULL,
    "end_at" DATETIME,
    "reason" TEXT,
    CONSTRAINT "outages_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "outages_camera_id_start_at_idx" ON "outages"("camera_id", "start_at");
CREATE INDEX "outages_start_at_idx" ON "outages"("start_at");
