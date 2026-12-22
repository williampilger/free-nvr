/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - Linha do banco -> EventInfo (com o rótulo da IA e a caixa)
 * 2026.12.21 - `protectedBy`: a gravação manual que cobre o movimento (para o cadeado e o "Tirar a proteção")
 * 2026.12.22 - Tags do evento (`EVENT_TAGS` no include das consultas) e ações em massa (`eventsBulk`): pôr/tirar tag,
 *   proteger, tirar a proteção e excluir só o evento, em vários eventos de uma vez.
 */
import 'server-only';
import { prisma } from '@nvr/db';
import { OBJECT_LABELS, type EventInfo, type EventsBulkParsed, type EventsBulkResult, type ObjectLabel, type TagInfo } from '@nvr/shared';
import type { AuthInfo } from '@/lib/authenticate';
import { ForbiddenError, NotFoundError } from '@/lib/errors';
import LogSystem from '@/lib/LogSystem';
import { removeManual } from './exports';
import { deleteEvent, protectSpan } from './recordings';

type TagRow = { Tag: { id: number, name: string, color: string } };
type Row = {
    id: number, cameraId: number, type: EventInfo['type'], startAt: Date, endAt: Date | null, score: number, snapshot: string | null, label: string | null, box: string | null,
    /** com `include: EVENT_TAGS` */
    Tags?: TagRow[],
};

/** use no `include` da consulta de eventos: as tags vão junto */
export const EVENT_TAGS = { Tags: { select: { Tag: { select: { id: true, name: true, color: true } } } } } as const;

const tagsOf = (e: Row): TagInfo[] => (e.Tags ?? []).map(t => t.Tag).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));

function parseBox(v: string | null): EventInfo['box'] {
    if (!v) return null;
    try {
        const b = JSON.parse(v) as unknown;
        return Array.isArray(b) && b.length === 4 && b.every(n => typeof n === 'number' && Number.isFinite(n)) ? b as EventInfo['box'] : null;
    } catch {
        return null;
    }
}

type Manual = { id: number, cameraId: number, startAt: Date, endAt: Date | null };

/** a gravação manual que encosta no movimento (a própria, se é manual) */
export function protectorOf(e: Row, manuals: Manual[]): number | null {
    if (e.type === 'manual') return e.id;
    const s = e.startAt.getTime(), en = (e.endAt ?? new Date()).getTime();
    return manuals.find(m => m.cameraId === e.cameraId && m.startAt.getTime() <= en && (m.endAt ?? new Date()).getTime() >= s)?.id ?? null;
}

/** as gravações manuais que podem cobrir estes eventos */
export async function manualsFor(rows: Row[]): Promise<Manual[]> {
    if (!rows.length) return [];
    const ids = [...new Set(rows.map(r => r.cameraId))];
    const from = new Date(Math.min(...rows.map(r => r.startAt.getTime())));
    const to = new Date(Math.max(...rows.map(r => (r.endAt ?? new Date()).getTime())));
    return prisma.event.findMany({
        where: { cameraId: { in: ids }, type: 'manual', startAt: { lte: to }, OR: [{ endAt: null }, { endAt: { gte: from } }] },
        select: { id: true, cameraId: true, startAt: true, endAt: true },
    });
}

export const toEventInfo = (e: Row, cameraName: string, manuals: Manual[] = []): EventInfo => ({
    id: e.id,
    cameraId: e.cameraId,
    cameraName,
    type: e.type,
    startAt: e.startAt.toISOString(),
    endAt: e.endAt?.toISOString() ?? null,
    score: e.score,
    hasSnapshot: !!e.snapshot,
    label: (OBJECT_LABELS as readonly string[]).includes(e.label ?? '') ? e.label as ObjectLabel : null,
    box: parseBox(e.box),
    protectedBy: protectorOf(e, manuals),
    tags: tagsOf(e),
});

/** folga em volta do movimento ao proteger (igual à do menu do evento: a detecção pega o começo e o fim com atraso) */
const MARGIN_MS = 5000;

/**
 * 🔐 - ações em massa. Só valem os eventos das câmeras que a pessoa vê (os outros são ignorados, como se não
 * existissem). Tirar a proteção e excluir: administrador.
 */
export async function eventsBulk(auth: AuthInfo, d: EventsBulkParsed): Promise<EventsBulkResult> {
    const admin = auth.user.role === 'admin';
    if ((d.action === 'unprotect' || d.action === 'delete') && !admin) throw new ForbiddenError('Só o administrador pode fazer isso', 261222110101);
    const ids = [...new Set(d.ids)];
    const evs = await prisma.event.findMany({
        where: { id: { in: ids }, Camera: { deletedAt: null }, ...(auth.cameraIds ? { cameraId: { in: [...auth.cameraIds] } } : {}) },
        select: { id: true, cameraId: true, type: true, startAt: true, endAt: true, score: true, snapshot: true, label: true, box: true },
    });
    if (!evs.length) throw new NotFoundError('Evento não encontrado', 261222110102);
    const evIds = evs.map(e => e.id);
    const log = (msg: string, extra: Record<string, unknown> = {}) => LogSystem.info(261222110103, msg, { userId: auth.user.id, action: d.action, events: evIds.length, ...extra });
    const res = (done: number, msg: string): EventsBulkResult => ({ done, skipped: evs.length - done, msg });

    switch (d.action) {
        case 'tag': {
            const tags = await prisma.tag.findMany({ where: { id: { in: d.tagIds } }, select: { id: true, name: true } });
            if (tags.length !== new Set(d.tagIds).size) throw new NotFoundError('Tag não encontrada (foi excluída?)', 261222110104);
            const have = await prisma.eventTag.findMany({ where: { eventId: { in: evIds }, tagId: { in: tags.map(t => t.id) } }, select: { eventId: true, tagId: true } });
            const key = (e: number, t: number) => `${e}:${t}`;
            const had = new Set(have.map(h => key(h.eventId, h.tagId)));
            const add = evIds.flatMap(e => tags.filter(t => !had.has(key(e, t.id))).map(t => ({ eventId: e, tagId: t.id })));
            if (add.length) await prisma.eventTag.createMany({ data: add });
            const n = new Set(add.map(a => a.eventId)).size;
            log(`tag ${tags.map(t => t.name).join(', ')} em ${n} evento(s)`, { tagIds: d.tagIds });
            return res(n, `261222110105 - Tag ${tags.map(t => `"${t.name}"`).join(', ')} em ${n} evento(s)${n < evs.length ? ` (${evs.length - n} já tinham)` : ''}`);
        }
        case 'untag': {
            const have = await prisma.eventTag.findMany({ where: { eventId: { in: evIds }, tagId: { in: d.tagIds } }, select: { eventId: true } });
            await prisma.eventTag.deleteMany({ where: { eventId: { in: evIds }, tagId: { in: d.tagIds } } });
            const n = new Set(have.map(h => h.eventId)).size;
            log(`tag tirada de ${n} evento(s)`, { tagIds: d.tagIds });
            return res(n, `261222110106 - Tag tirada de ${n} evento(s)`);
        }
        case 'protect': {
            let n = 0;
            // a gravação manual já é a proteção
            for (const e of evs.filter(x => x.type === 'motion').sort((a, b) => a.startAt.getTime() - b.startAt.getTime())) {
                const r = await protectSpan(e.cameraId, new Date(e.startAt.getTime() - MARGIN_MS), new Date((e.endAt ?? new Date()).getTime() + MARGIN_MS));
                if (r === 'done') n++;
            }
            log(`${n} evento(s) protegido(s)`);
            return res(n, `261222110107 - ${n} evento(s) protegido(s)${n < evs.length ? ` (${evs.length - n} já protegido(s) ou sem vídeo)` : ''}`);
        }
        case 'unprotect': {
            const manuals = await manualsFor(evs);
            const prot = [...new Set(evs.map(e => protectorOf(e, manuals)).filter((x): x is number => x !== null))];
            const open = new Set(manuals.filter(m => !m.endAt).map(m => m.id));
            let n = 0;
            for (const id of prot) {
                if (open.has(id)) continue;
                await removeManual(id);
                n++;
            }
            log(`proteção tirada: ${n} gravação(ões) manual(is)`, { manualIds: prot });
            return res(Math.min(n, evs.length), `261222110108 - Proteção tirada de ${n} gravação(ões) manual(is)${open.size ? ' (as que ainda estão gravando ficaram)' : ''}`);
        }
        case 'delete': {
            const motion = evs.filter(e => e.type === 'motion');
            for (const e of motion) await deleteEvent(auth, e.id);
            log(`${motion.length} evento(s) excluído(s) (o vídeo fica)`);
            return res(motion.length, `261222110109 - ${motion.length} evento(s) excluído(s); o vídeo continua na linha do tempo${motion.length < evs.length ? '. Gravações manuais não saem assim: tire a proteção ou exclua o vídeo' : ''}`);
        }
    }
}
