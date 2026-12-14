/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Encerrar um aparelho
 */
import { idParam, revokeSessions, route } from '@/lib/authenticate';
import { msg } from '@/lib/http';

/** 🔐 */
export const DELETE = route<{ id: string }>({}, async ({ auth, params }) => {
    await revokeSessions(auth.user.id, { onlyId: idParam(params.id) });
    return msg(261214190601, 'Aparelho desconectado');
});
