/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Ponto de entrada do pacote @nvr/db (somente Node)
 * 2026.12.21 - onvif + ptz (o PTZ é usado pela web e pelo recorder); push (avisos) e extras (luz/sirene, modo do alarme)
 */
export { prisma, dbReady } from './client';
export * from './paths';
export * from './settings';
export * from './backup';
export * from './onvif';
export * from './ptz';
export * from './push';
export * from './extras';
export * from './generated/prisma/client';
