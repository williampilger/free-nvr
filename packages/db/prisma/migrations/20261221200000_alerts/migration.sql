-- 2026.12.21 - Zonas, avisos por push, alarme por horário e recursos da câmera (luz, sirene, falar)
ALTER TABLE "cameras" ADD COLUMN "zones" TEXT;
ALTER TABLE "cameras" ADD COLUMN "motion_in_zones_only" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "cameras" ADD COLUMN "alerts" TEXT;
ALTER TABLE "cameras" ADD COLUMN "alarm" TEXT;
ALTER TABLE "cameras" ADD COLUMN "extras" TEXT;

CREATE TABLE "push_subscriptions" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "session_id" INTEGER,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "device_name" TEXT NOT NULL,
    "alerts" BOOLEAN NOT NULL DEFAULT true,
    "alarms" BOOLEAN NOT NULL DEFAULT true,
    "camera_ids" TEXT,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_sent_at" DATETIME,
    CONSTRAINT "push_subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_user_id_idx" ON "push_subscriptions"("user_id");
