/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Tirar a proteção de uma gravação manual (os trechos voltam a seguir a limpeza normal)
 * 2026.12.21 - Evento de movimento: sai da lista (com a foto); o vídeo fica
 */
import { idParam, route } from '@/lib/authenticate';
import LogSystem from '@/lib/LogSystem';
import { prisma } from '@nvr/db';
import { removeManual } from '@/server/exports';
import { deleteEvent } from '@/server/recordings';

/** 🔐 admin */
export const DELETE = route<{ id: string }>({ auth: 'admin' }, async ({ params, auth }) => {
    const id = idParam(params.id);
    const ev = await prisma.event.findUnique({ where: { id }, select: { type: true } });
    if (ev?.type === 'motion') {
        await deleteEvent(auth, id);
        return { msg: '261221221003 - Evento excluído (o vídeo continua na linha do tempo)' };
    }
    await removeManual(id);
    LogSystem.info(261216150401, `Proteção da gravação manual #${id} removida`, { userId: auth.user.id });
    return { msg: '261216150402 - Proteção removida: os trechos seguem a limpeza normal' };
});
