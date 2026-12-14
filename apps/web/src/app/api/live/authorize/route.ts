/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Pergunta do gateway (gateway.mjs): este cookie pode assistir esta câmera?
 */
import { parseStreamName } from '@nvr/shared';
import { prisma } from '@nvr/db';
import { canSee, route } from '@/lib/authenticate';

/**
 * 🔐 204 = pode | 401 = não logado | 404 = não pode / não existe.
 * src vazio = só confere o login (pedaços do HLS, que não levam o nome da câmera).
 */
export const GET = route({ auth: 'optional' }, async ({ req, auth }) => {
    if (!auth) return new Response(null, { status: 401 });
    const src = req.nextUrl.searchParams.get('src') ?? '';
    if (!src) return new Response(null, { status: 204 });
    const s = parseStreamName(src);
    if (!s || !canSee(auth, s.cameraId)) return new Response(null, { status: 404 });
    const cam = await prisma.camera.findFirst({ where: { id: s.cameraId, deletedAt: null, enabled: true }, select: { id: true } });
    return new Response(null, { status: cam ? 204 : 404 });
});
