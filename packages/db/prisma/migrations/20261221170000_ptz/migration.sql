-- 2026.12.21 - PTZ: configuração na câmera e estado (posição, quem está mexendo, o que a câmera suporta)
ALTER TABLE "cameras" ADD COLUMN "ptz" TEXT;

CREATE TABLE "ptz_state" (
    "camera_id" INTEGER NOT NULL PRIMARY KEY,
    "pan" REAL NOT NULL DEFAULT 0,
    "tilt" REAL NOT NULL DEFAULT 0,
    "zoom" REAL NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL DEFAULT 'estimate',
    "vel_pan" REAL NOT NULL DEFAULT 0,
    "vel_tilt" REAL NOT NULL DEFAULT 0,
    "vel_zoom" REAL NOT NULL DEFAULT 0,
    "vel_since" DATETIME,
    "manual_until" DATETIME,
    "last_move_at" DATETIME,
    "caps" TEXT,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "ptz_state_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
