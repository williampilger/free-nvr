/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Saúde do container (healthcheck do Docker)
 */
import { prisma } from '@nvr/db';
import { route } from '@/lib/authenticate';

/** 🔓 200 se o banco responde */
export const GET = route({ auth: 'none' }, async () => {
    await prisma.$queryRawUnsafe('SELECT 1');
    return { ok: true };
});
