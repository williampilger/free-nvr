/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configuração do Prisma 7 (base: webcast). O banco é um arquivo SQLite em `<NVR_DATA_DIR>/db/nvr.db`:
 *   ninguém precisa configurar banco para usar o sistema.
 * ⚠️ No container (init), o .env não existe: as variáveis vêm do docker-compose.
 */
import path from 'node:path';
import { config } from 'dotenv';
import { defineConfig } from 'prisma/config';
import { databaseUrl } from './src/paths';

config({ path: path.resolve(import.meta.dirname, '../../.env'), quiet: true });

export default defineConfig({
    schema: 'prisma/schema.prisma',
    migrations: {
        path: 'prisma/migrations',
    },
    datasource: {
        url: databaseUrl(),
    },
});
