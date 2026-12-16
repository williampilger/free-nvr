/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Dias com gravação (calendário da tela Gravações)
 */
import type { RecordingDays } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { InputError } from '@/lib/errors';
import { recordingDays } from '@/server/exports';

/** 🔐 ?cameraIds=1,2&start=<ms da meia-noite local do 1º dia>&days=42 */
export const GET = route({}, async ({ req, auth }): Promise<RecordingDays> => {
    const q = req.nextUrl.searchParams;
    const ids = (q.get('cameraIds') ?? '').split(',').map(Number).filter(n => Number.isInteger(n) && n > 0).slice(0, 16);
    const start = Number(q.get('start'));
    const days = Number(q.get('days') ?? 42);
    if (!Number.isFinite(start) || !Number.isInteger(days) || days < 1 || days > 62) throw new InputError('Intervalo inválido', 261216150301);
    return { days: await recordingDays(auth, ids, start, days) };
});
