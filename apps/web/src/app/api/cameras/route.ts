/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Câmeras: lista (as que o usuário pode ver) e cadastro
 */
import { zodSchema_cameraSave } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import LogSystem from '@/lib/LogSystem';
import { createCamera, listCameras } from '@/server/cameras';

/** 🔐 com a situação de cada uma (o recorder atualiza a cada ~5 s) */
export const GET = route({}, async ({ auth }) => ({ cameras: await listCameras(auth) }));

/** 🔐 admin */
export const POST = route({ auth: 'admin' }, async ({ req, auth }) => {
    const camera = await createCamera(zodSchema_cameraSave.parse(await req.json()));
    LogSystem.info(261214190701, `Câmera criada: ${camera.name} (#${camera.id})`, { userId: auth.user.id });
    return { msg: '261214190702 - Câmera adicionada', camera };
});
