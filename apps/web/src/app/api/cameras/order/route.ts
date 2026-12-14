/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Ordem das câmeras na grade
 */
import { zodSchema_cameraOrder } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { reorderCameras } from '@/server/cameras';

/** 🔐 admin */
export const PUT = route({ auth: 'admin' }, async ({ req }) => {
    await reorderCameras(zodSchema_cameraOrder.parse(await req.json()).ids);
    return { ok: true };
});
