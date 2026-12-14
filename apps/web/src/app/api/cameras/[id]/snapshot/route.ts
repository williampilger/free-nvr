/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Foto atual da câmera (miniaturas e capa do ao vivo)
 */
import { streamName } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { NotFoundError } from '@/lib/errors';
import { getVisibleCamera } from '@/server/cameras';
import { snapshotOf } from '@/server/go2rtc';

/** 🔐 ?sub=1 usa a imagem secundária (mais leve) */
export const GET = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const c = await getVisibleCamera(auth, idParam(params.id));
    const jpg = await snapshotOf(streamName(c.id, req.nextUrl.searchParams.get('sub') === '1'));
    if (!jpg) throw new NotFoundError('Sem imagem da câmera agora', 261214190901);
    return new Response(new Uint8Array(jpg), { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=5' } });
});
