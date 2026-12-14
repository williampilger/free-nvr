/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Trocar a própria senha (encerra os outros aparelhos)
 */
import { prisma } from '@nvr/db';
import { zodSchema_password } from '@nvr/shared';
import { revokeSessions, route } from '@/lib/authenticate';
import { InputError } from '@/lib/errors';
import { hitRate } from '@/lib/rateLimit';
import { checkPassword, hashPassword } from '@/server/users';

/** 🔐 */
export const POST = route({}, async ({ req, auth }) => {
    hitRate(`pwd:${auth.user.id}`, 10, 900);
    const d = zodSchema_password.parse(await req.json());
    const u = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id } });
    if (!(await checkPassword(u.passwordHash, d.currentPassword))) throw new InputError('Senha atual incorreta', 261214190501);
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await hashPassword(d.newPassword) } });
    const outros = await revokeSessions(u.id, { keepId: auth.sessionId });
    return { msg: '261214190502 - Senha alterada', outrosAparelhos: outros };
});
