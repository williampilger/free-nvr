/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Minha conta: nome e nome do aparelho
 */
import { prisma } from '@nvr/db';
import { zodSchema_meUpdate } from '@nvr/shared';
import { invalidateAuth, route } from '@/lib/authenticate';
import { msg } from '@/lib/http';

/** 🔐 */
export const PATCH = route({}, async ({ req, auth }) => {
    const d = zodSchema_meUpdate.parse(await req.json());
    if (d.name) await prisma.user.update({ where: { id: auth.user.id }, data: { name: d.name } });
    if (d.deviceName) await prisma.userSession.update({ where: { id: auth.sessionId }, data: { deviceName: d.deviceName } });
    invalidateAuth(i => i.user.id === auth.user.id);
    return msg(261214190401, 'Dados atualizados');
});
