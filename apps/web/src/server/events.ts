/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.19 - Linha do banco -> EventInfo (com o rótulo da IA e a caixa)
 */
import 'server-only';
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

export const toEventInfo = (e: Row, cameraName: string): EventInfo => ({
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
});
