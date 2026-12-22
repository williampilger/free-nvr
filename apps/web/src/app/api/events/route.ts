/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Eventos de movimento (lista, mais novos primeiro, paginada por "antes de")
 */
import { prisma } from '@nvr/db';
import { OBJECT_LABELS, type EventInfo } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { manualsFor, toEventInfo } from '@/server/events';

/** 🔐 ?cameraId=&before=ISO&limit=60&from=ISO&labels=person,vehicle ("other" inclui os sem rótulo, de antes da IA) */
export const GET = route({}, async ({ req, auth }) => {
    const q = req.nextUrl.searchParams;
    const cameraId = Number(q.get('cameraId')) || undefined;
    const before = q.get('before') ? new Date(q.get('before')!) : undefined;
    const from = q.get('from') ? new Date(q.get('from')!) : undefined;
    const limit = Math.min(200, Math.max(1, Number(q.get('limit')) || 60));
    const visible = auth.cameraIds ? [...auth.cameraIds] : undefined;
    const labels = (q.get('labels') ?? '').split(',').filter(l => (OBJECT_LABELS as readonly string[]).includes(l));
    const rows = await prisma.event.findMany({
        where: {
            Camera: { deletedAt: null },
            // a tela Eventos é de movimento; gravações manuais aparecem na linha do tempo das gravações
            type: 'motion',
            cameraId: cameraId ? (visible && !visible.includes(cameraId) ? -1 : cameraId) : (visible ? { in: visible } : undefined),
            startAt: { lt: before && !Number.isNaN(before.getTime()) ? before : undefined, gte: from && !Number.isNaN(from.getTime()) ? from : undefined },
            ...(labels.length ? { OR: [{ label: { in: labels } }, ...(labels.includes('other') ? [{ label: null }] : [])] } : {}),
        },
        include: { Camera: { select: { name: true } } },
        orderBy: { startAt: 'desc' },
        take: limit,
    });
    const manuals = await manualsFor(rows);
    const events: EventInfo[] = rows.map(e => toEventInfo(e, e.Camera.name, manuals));
    return { events, hasMore: rows.length === limit };
});
