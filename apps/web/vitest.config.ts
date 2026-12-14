/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Vitest do web: alias `@/` e `server-only` neutro (base: webcast)
 */
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        alias: {
            '@': path.resolve(import.meta.dirname, 'src'),
            'server-only': path.resolve(import.meta.dirname, 'test/server-only.ts'),
        },
    },
    test: { environment: 'node', env: { LOG_LEVEL: 'silent', LOG_PRETTY: 'false' } },
});
