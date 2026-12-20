-- 2026.12.20 - Detecção simples (sem IA) por câmera e registro do movimento (diagnóstico)
ALTER TABLE "cameras" ADD COLUMN "detect_mode" TEXT NOT NULL DEFAULT 'ai';
ALTER TABLE "cameras" ADD COLUMN "motion_debug" BOOLEAN NOT NULL DEFAULT false;
