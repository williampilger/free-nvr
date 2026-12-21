/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Mandar um aviso (ou alarme) de teste para este aparelho
 */
import { zodSchema_pushTest } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { pushTest } from '@/server/alerts';

/** 🔐 usuário (só os próprios aparelhos) */
export const POST = route({}, async ({ req, auth }) => {
    const d = zodSchema_pushTest.parse(await req.json());
    return pushTest(auth, d.endpoint, d.kind);
});
