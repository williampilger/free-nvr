/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Trechos gravados de uma câmera num intervalo (linha do tempo)
 * 2026.12.20 - `motionLog`: há registro do movimento (diagnóstico) em algum dia do intervalo
 * 2026.12.21 - `outages`: quando a câmera ficou sem imagem ou o gravador esteve parado
 * 2026.12.22 - Eventos com as tags
 */
import fs from 'node:fs';
import { prisma } from '@nvr/db';
import { motionLogDirRel, type EventInfo, type OutageInfo, type SegmentInfo } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { InputError } from '@/lib/errors';
import { getVisibleCamera } from '@/server/cameras';
import { EVENT_TAGS, toEventInfo } from '@/server/events';
import { recordingPath } from '@/server/files';

/** há pasta do registro do movimento para algum dia (UTC) do intervalo */
function hasMotionLog(cameraId: number, from: Date, to: Date) {
    for (let d = Math.floor(from.getTime() / 86_400_000) * 86_400_000; d < to.getTime(); d += 86_400_000) {
        try { if (fs.existsSync(recordingPath(`${motionLogDirRel(cameraId)}/${new Date(d).toISOString().slice(0, 10)}`))) return true; } catch { /* caminho inválido */ }
    }
    return false;
}

/** 🔐 ?from=ISO&to=ISO (até 3 dias). Inclui os eventos e as quedas (sem imagem) do intervalo. */
export const GET = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const c = await getVisibleCamera(auth, idParam(params.id));
    const from = new Date(req.nextUrl.searchParams.get('from') ?? '');
    const to = new Date(req.nextUrl.searchParams.get('to') ?? '');
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from || to.getTime() - from.getTime() > 3 * 86_400_000) throw new InputError('Intervalo inválido', 261214191001);
    const [segs, evs, outs] = await Promise.all([
        prisma.segment.findMany({ where: { cameraId: c.id, startAt: { lt: to }, endAt: { gt: from } }, orderBy: { startAt: 'asc' } }),
        prisma.event.findMany({ where: { cameraId: c.id, startAt: { lt: to }, OR: [{ endAt: null }, { endAt: { gt: from } }] }, include: EVENT_TAGS, orderBy: { startAt: 'asc' } }),
        // gravador parado vale para todas as câmeras, mas só depois que esta existia
        prisma.outage.findMany({
            where: { startAt: { lt: to }, AND: [{ OR: [{ cameraId: c.id }, { kind: 'system', endAt: { gt: c.createdAt } }] }, { OR: [{ endAt: null }, { endAt: { gt: from } }] }] },
            orderBy: { startAt: 'asc' },
        }),
    ]);
    const segments: SegmentInfo[] = segs.map(s => ({ id: s.id, startAt: s.startAt.toISOString(), endAt: s.endAt.toISOString(), sizeBytes: s.sizeBytes, hasMotion: s.hasMotion, keep: s.keep, quality: s.quality === 'sub' ? 'sub' : 'main' }));
    const manuals = evs.filter(e => e.type === 'manual');
    const events: EventInfo[] = evs.map(e => toEventInfo(e, c.name, manuals));
    const outages: OutageInfo[] = outs.map(o => ({
        kind: o.kind,
        startAt: (o.kind === 'system' && o.startAt < c.createdAt ? c.createdAt : o.startAt).toISOString(),
        endAt: o.endAt?.toISOString() ?? null,
        reason: o.reason,
    }));
    return { segments, events, outages, motionLog: hasMotionLog(c.id, from, to) };
});
