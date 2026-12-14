/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Primeiro acesso: cria o administrador (só funciona com o sistema sem nenhum usuário)
 */
import { NextResponse } from 'next/server';
import { prisma, saveSettings } from '@nvr/db';
import { zodSchema_setup } from '@nvr/shared';
import { clientIp, createSession, route, setSessionCookie } from '@/lib/authenticate';
import { InconsistencyError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';
import { hitRate } from '@/lib/rateLimit';
import { hashPassword } from '@/server/users';

/**
 * 🔓 ⚠️ Sem login: qualquer um na rede pode fazer o primeiro acesso enquanto não houver usuário.
 *    Por isso: faça o primeiro acesso logo depois de subir o sistema (o README avisa).
 */
export const POST = route({ auth: 'none' }, async ({ req }) => {
    hitRate(`setup:${clientIp(req)}`, 10, 900);
    const d = zodSchema_setup.parse(await req.json());
    const passwordHash = await hashPassword(d.password);
    const user = await prisma.$transaction(async tx => {
        if (await tx.user.count()) throw new InconsistencyError('O primeiro acesso já foi feito. Entre com o seu usuário.', 261214190101);
        return tx.user.create({ data: { name: d.name, login: d.login, passwordHash, role: 'admin', allCameras: true } });
    });
    if (d.systemName) await saveSettings({ systemName: d.systemName });
    LogSystem.INFO(261214190102, `Primeiro acesso: administrador "${user.login}" criado`, { userId: user.id });
    const s = await createSession(user.id, d.deviceName || 'Navegador', req);
    const res = NextResponse.json({ ok: true });
    setSessionCookie(req, res, s);
    return res;
});
