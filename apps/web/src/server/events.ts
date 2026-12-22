/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - Linha do banco -> EventInfo (com o rótulo da IA e a caixa)
 * 2026.12.21 - `protectedBy`: a gravação manual que cobre o movimento (para o cadeado e o "Tirar a proteção")
 */
import 'server-only';
import { prisma } from '@nvr/db';
import { OBJECT_LABELS, type EventInfo, type ObjectLabel } from '@nvr/shared';

type Row = { id: number, cameraId: number, type: EventInfo['type'], startAt: Date, endAt: Date | null, score: number, snapshot: string | null, label: string | null, box: string | null };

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
});
