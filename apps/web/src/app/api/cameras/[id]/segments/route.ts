/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Trechos gravados de uma câmera num intervalo (linha do tempo)
 */
import { prisma } from '@nvr/db';
import type { EventInfo, SegmentInfo } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { InputError } from '@/lib/errors';
import { getVisibleCamera } from '@/server/cameras';

/** 🔐 ?from=ISO&to=ISO (até 3 dias). Inclui os eventos do intervalo. */
export const GET = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const c = await getVisibleCamera(auth, idParam(params.id));
    const from = new Date(req.nextUrl.searchParams.get('from') ?? '');
    const to = new Date(req.nextUrl.searchParams.get('to') ?? '');
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 3 * 86_400_000) throw new InputError('Intervalo inválido', 261214191001);
    const [segs, evs] = await Promise.all([
        prisma.segment.findMany({ where: { cameraId: c.id, startAt: { lt: to }, endAt: { gt: from } }, orderBy: { startAt: 'asc' } }),
        prisma.event.findMany({ where: { cameraId: c.id, startAt: { lt: to }, OR: [{ endAt: null }, { endAt: { gt: from } }] }, orderBy: { startAt: 'asc' } }),
    ]);
    const segments: SegmentInfo[] = segs.map(s => ({ id: s.id, startAt: s.startAt.toISOString(), endAt: s.endAt.toISOString(), sizeBytes: s.sizeBytes, hasMotion: s.hasMotion, keep: s.keep, quality: s.quality === 'sub' ? 'sub' : 'main' }));
    const events: EventInfo[] = evs.map(e => ({ id: e.id, cameraId: c.id, cameraName: c.name, type: e.type, startAt: e.startAt.toISOString(), endAt: e.endAt?.toISOString() ?? null, score: e.score, hasSnapshot: !!e.snapshot }));
    return { segments, events };
});
