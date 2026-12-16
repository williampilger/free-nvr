/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Foto atual da câmera (miniaturas e capa do ao vivo)
 * 2026.12.16 - Primeiro a foto que o recorder mantém em disco (1 por segundo, da imagem secundária): sai NA HORA.
 *              Pedir ao go2rtc espera o próximo quadro-chave da câmera (segundos), então ele só entra quando a foto
 *              em disco está velha (recorder parado) ou com ?hd=1 (foto da imagem principal).
 */
import fs from 'node:fs';
import { LIVE_SNAPSHOT_MAX_AGE_MS, liveSnapshotRel, streamName } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { NotFoundError } from '@/lib/errors';
import { getVisibleCamera } from '@/server/cameras';
import { recordingPath } from '@/server/files';
import { snapshotOf } from '@/server/go2rtc';

const jpeg = (b: Buffer, ageMs: number | null) => new Response(new Uint8Array(b), {
    headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-cache', ...(ageMs !== null ? { 'X-Snapshot-Age-Ms': String(Math.round(ageMs)) } : {}) },
});

/** foto em disco, se for recente */
function cached(cameraId: number): { buf: Buffer, ageMs: number } | null {
    try {
        const abs = recordingPath(liveSnapshotRel(cameraId));
        const st = fs.statSync(abs);
        const ageMs = Date.now() - st.mtimeMs;
        if (ageMs > LIVE_SNAPSHOT_MAX_AGE_MS) return null;
        const buf = fs.readFileSync(abs);
        return buf.length > 100 ? { buf, ageMs } : null;
    } catch {
        return null;
    }
}

/** 🔐 ?hd=1: foto da imagem principal pelo go2rtc (mais lenta). ?sub=1: aceito por compatibilidade */
export const GET = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const c = await getVisibleCamera(auth, idParam(params.id));
    const hd = req.nextUrl.searchParams.get('hd') === '1';
    if (!hd) {
        const hit = cached(c.id);
        if (hit) return jpeg(hit.buf, hit.ageMs);
    }
    const jpg = await snapshotOf(streamName(c.id, !hd));
    if (!jpg) throw new NotFoundError('Sem imagem da câmera agora', 261214190901);
    return jpeg(jpg, null);
});
