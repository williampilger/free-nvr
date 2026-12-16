/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Tirar a proteção de uma gravação manual (os trechos voltam a seguir a limpeza normal)
 */
import { idParam, route } from '@/lib/authenticate';
import LogSystem from '@/lib/LogSystem';
import { removeManual } from '@/server/exports';

/** 🔐 admin */
export const DELETE = route<{ id: string }>({ auth: 'admin' }, async ({ params, auth }) => {
    const id = idParam(params.id);
    await removeManual(id);
    LogSystem.info(261216150401, `Proteção da gravação manual #${id} removida`, { userId: auth.user.id });
    return { msg: '261216150402 - Proteção removida: os trechos seguem a limpeza normal' };
});
