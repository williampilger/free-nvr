/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Arquivo de vídeo gravado (com Range); ?download=1 baixa
 */
import { prisma } from '@nvr/db';
import { canSee, idParam, route } from '@/lib/authenticate';
import { NotFoundError } from '@/lib/errors';
import { recordingPath, sendFile } from '@/server/files';

/** 🔐 */
export const GET = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const s = await prisma.segment.findUnique({ where: { id: idParam(params.id) }, include: { Camera: { select: { name: true } } } });
    if (!s || !canSee(auth, s.cameraId)) throw new NotFoundError('Gravação não encontrada', 261214191101);
    const dl = req.nextUrl.searchParams.get('download') === '1';
    const stamp = s.startAt.toISOString().slice(0, 19).replace(/[T:]/g, '-');
    const safe = s.Camera.name.normalize('NFD').replace(/[^\w-]+/g, '_').slice(0, 40);
    return sendFile(req, recordingPath(s.path), { type: 'video/mp4', downloadName: dl ? `${safe}_${stamp}.mp4` : undefined });
});
