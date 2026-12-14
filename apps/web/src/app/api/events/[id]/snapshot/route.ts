/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Foto de um evento
 */
import { prisma } from '@nvr/db';
import { canSee, idParam, route } from '@/lib/authenticate';
import { NotFoundError } from '@/lib/errors';
import { recordingPath, sendFile } from '@/server/files';

/** 🔐 */
export const GET = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const e = await prisma.event.findUnique({ where: { id: idParam(params.id) } });
    if (!e || !e.snapshot || !canSee(auth, e.cameraId)) throw new NotFoundError('Foto não encontrada', 261214191201);
    return sendFile(req, recordingPath(e.snapshot), { type: 'image/jpeg', cache: 'private, max-age=86400, immutable' });
});
