-- CreateTable
CREATE TABLE "users" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "login" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'viewer',
    "all_cameras" BOOLEAN NOT NULL DEFAULT true,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "last_login_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "device_name" TEXT NOT NULL,
    "user_agent" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" DATETIME NOT NULL,
    "revoked_at" DATETIME,
    CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "user_cameras" (
    "user_id" INTEGER NOT NULL,
    "camera_id" INTEGER NOT NULL,

    PRIMARY KEY ("user_id", "camera_id"),
    CONSTRAINT "user_cameras_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "user_cameras_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "cameras" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "name" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "source_main" TEXT NOT NULL,
    "source_sub" TEXT,
    "connection" TEXT,
    "record_mode" TEXT NOT NULL DEFAULT 'continuous',
    "record_audio" BOOLEAN NOT NULL DEFAULT true,
    "transcode" TEXT NOT NULL DEFAULT 'copy',
    "retention_days" INTEGER,
    "motion_enabled" BOOLEAN NOT NULL DEFAULT true,
    "motion_sensitivity" INTEGER NOT NULL DEFAULT 50,
    "pre_seconds" INTEGER NOT NULL DEFAULT 5,
    "post_seconds" INTEGER NOT NULL DEFAULT 10,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "deleted_at" DATETIME,
    "purge_requested" BOOLEAN NOT NULL DEFAULT false
);

-- CreateTable
CREATE TABLE "camera_status" (
    "camera_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "state" TEXT NOT NULL,
    "recording" BOOLEAN NOT NULL DEFAULT false,
    "motion" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "last_segment_at" DATETIME,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "camera_status_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "segments" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "camera_id" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "start_at" DATETIME NOT NULL,
    "end_at" DATETIME NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "has_motion" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "segments_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "events" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "camera_id" INTEGER NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'motion',
    "start_at" DATETIME NOT NULL,
    "end_at" DATETIME,
    "score" REAL NOT NULL DEFAULT 0,
    "snapshot" TEXT,
    CONSTRAINT "events_camera_id_fkey" FOREIGN KEY ("camera_id") REFERENCES "cameras" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "value" TEXT NOT NULL,
    "updated_at" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "users_login_key" ON "users"("login");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_token_hash_key" ON "user_sessions"("token_hash");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions"("user_id");

-- CreateIndex
CREATE INDEX "user_cameras_camera_id_idx" ON "user_cameras"("camera_id");

-- CreateIndex
CREATE UNIQUE INDEX "segments_path_key" ON "segments"("path");

-- CreateIndex
CREATE INDEX "segments_camera_id_start_at_idx" ON "segments"("camera_id", "start_at");

-- CreateIndex
CREATE INDEX "segments_start_at_idx" ON "segments"("start_at");

-- CreateIndex
CREATE INDEX "events_camera_id_start_at_idx" ON "events"("camera_id", "start_at");

-- CreateIndex
CREATE INDEX "events_start_at_idx" ON "events"("start_at");
