/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Sair (encerra a sessão deste aparelho)
 */
import { NextResponse } from 'next/server';
import { clearSessionCookie, revokeSession, route, sessionToken } from '@/lib/authenticate';

/** 🔓 */
export const POST = route({ auth: 'none' }, async ({ req }) => {
    const t = sessionToken(req);
    if (t) await revokeSession(t);
    const res = NextResponse.json({ ok: true });
    clearSessionCookie(req, res);
    return res;
});
