/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Login
 */
import { NextResponse } from 'next/server';
import { prisma } from '@nvr/db';
import { zodSchema_login } from '@nvr/shared';
import { clientIp, createSession, route, setSessionCookie } from '@/lib/authenticate';
import { AuthError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';
import { clearRate, hitRate } from '@/lib/rateLimit';
import { checkPassword, dummyVerify } from '@/server/users';

/** 🔓 10 tentativas por 15 min, por IP e por usuário */
export const POST = route({ auth: 'none' }, async ({ req }) => {
    const d = zodSchema_login.parse(await req.json());
    hitRate(`login:ip:${clientIp(req)}`, 10, 900);
    hitRate(`login:user:${d.login}`, 10, 900);
    const user = await prisma.user.findUnique({ where: { login: d.login } });
    if (!user) await dummyVerify(d.password);
    if (!user || !(await checkPassword(user.passwordHash, d.password)) || !user.active) {
        LogSystem.warn(261214190301, `Login recusado: ${d.login}`);
        throw new AuthError('Usuário ou senha incorretos', 261214190302);
    }
    clearRate(`login:user:${d.login}`);
    const s = await createSession(user.id, d.deviceName || 'Navegador', req);
    LogSystem.info(261214190303, `Login: ${user.login}`, { userId: user.id });
    const res = NextResponse.json({ ok: true });
    setSessionCookie(req, res, s);
    return res;
});
