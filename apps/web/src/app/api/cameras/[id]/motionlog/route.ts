/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.20 - Registro do movimento de uma câmera num intervalo (para desenhar por cima da gravação)
 */
import fs from 'node:fs';
import { motionLogRel, type MotionLogEntry } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { InputError } from '@/lib/errors';
import { getVisibleCamera } from '@/server/cameras';
import { recordingPath } from '@/server/files';

/** intervalo máximo por pedido (o player pede o trecho que está tocando, com folga) */
const MAX_MS = 2 * 3600_000;

/** 🔐 ?from=ISO&to=ISO (até 2 h). Linhas do registro em ordem de tempo; vazio se não houver registro. */
export const GET = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const c = await getVisibleCamera(auth, idParam(params.id));
    const from = new Date(req.nextUrl.searchParams.get('from') ?? '').getTime();
    const to = new Date(req.nextUrl.searchParams.get('to') ?? '').getTime();
    if (Number.isNaN(from) || Number.isNaN(to) || to <= from || to - from > MAX_MS) throw new InputError('Intervalo inválido', 261220120101);
    const entries: MotionLogEntry[] = [];
    // um arquivo por hora (UTC) tocada pelo intervalo
    for (let h = Math.floor(from / 3600_000) * 3600_000; h < to; h += 3600_000) {
        let text: string;
        try { text = await fs.promises.readFile(recordingPath(motionLogRel(c.id, h)), 'utf8'); } catch { continue; }
        for (const line of text.split('\n')) {
            if (!line) continue;
            try {
                const e = JSON.parse(line) as MotionLogEntry;
                if (e.t >= from && e.t < to) entries.push(e);
            } catch { /* linha cortada (escrita em andamento) */ }
        }
    }
    entries.sort((a, b) => a.t - b.t);
    return { entries };
});
