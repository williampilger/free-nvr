-- 2026.12.17 - Uma gravação por câmera, com a fonte trocando entre a principal e a secundária

-- AlterTable
ALTER TABLE "cameras" ADD COLUMN "stream_mode" TEXT NOT NULL DEFAULT 'standard';

-- AlterTable
ALTER TABLE "segments" ADD COLUMN "quality" TEXT NOT NULL DEFAULT 'main';
