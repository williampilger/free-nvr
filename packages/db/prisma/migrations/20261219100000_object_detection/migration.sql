-- Identificação do que se moveu (IA): o que vira evento por câmera e o rótulo de cada evento
ALTER TABLE "cameras" ADD COLUMN "detect_labels" TEXT NOT NULL DEFAULT 'person,vehicle,animal,other';
ALTER TABLE "events" ADD COLUMN "label" TEXT;
ALTER TABLE "events" ADD COLUMN "labels" TEXT;
ALTER TABLE "events" ADD COLUMN "box" TEXT;
