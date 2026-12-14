/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Prisma Client singleton (SQLite via better-sqlite3) - base: webcast
 *
 * O mesmo arquivo é aberto por dois processos (web e recorder): modo WAL (leituras não esperam escritas) e
 * busy_timeout (uma escrita espera a outra em vez de falhar com SQLITE_BUSY).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3';
import { PrismaClient } from './generated/prisma/client';
import { dbFile } from './paths';

// ⚠️ No Next.js (dev) os módulos são recarregados a cada alteração: sem o cache no globalThis, cada reload abriria
// outra conexão com o arquivo.
const globalForPrisma = globalThis as unknown as { __nvrPrisma?: PrismaClient, __nvrPragmas?: Promise<void> };

function createClient() {
    const file = dbFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const adapter = new PrismaBetterSqlite3({ url: `file:${file}`, timeout: 10_000 });
    return new PrismaClient({
        adapter,
        log: process.env.PRISMA_LOG_QUERIES === 'true' ? ['query', 'warn', 'error'] : ['warn', 'error'],
    });
}

export const prisma = globalForPrisma.__nvrPrisma ?? createClient();
globalForPrisma.__nvrPrisma = prisma;

/** WAL + busy_timeout. Chamar uma vez no início do processo (idempotente). */
export function dbReady(): Promise<void> {
    globalForPrisma.__nvrPragmas ??= (async () => {
        await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
        await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 10000;');
        await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
    })();
    return globalForPrisma.__nvrPragmas;
}
