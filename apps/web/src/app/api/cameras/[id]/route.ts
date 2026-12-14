/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Uma câmera: detalhes (admin, com as fontes), alterar, remover
 */
import { zodSchema_cameraRemove, zodSchema_cameraSave } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import LogSystem from '@/lib/LogSystem';
import { getCameraDetail, removeCamera, updateCamera } from '@/server/cameras';

/** 🔐 admin ⚠️ a resposta tem a senha da câmera (nas fontes) */
export const GET = route<{ id: string }>({ auth: 'admin' }, async ({ params }) => ({ camera: await getCameraDetail(idParam(params.id)) }));

/** 🔐 admin */
export const PUT = route<{ id: string }>({ auth: 'admin' }, async ({ req, params, auth }) => {
    const camera = await updateCamera(idParam(params.id), zodSchema_cameraSave.parse(await req.json()));
    LogSystem.info(261214190801, `Câmera alterada: ${camera.name} (#${camera.id})`, { userId: auth.user.id });
    return { msg: '261214190802 - Câmera salva', camera };
});

/** 🔐 admin. purgeRecordings: apaga as gravações já (senão vencem pela retenção) */
export const DELETE = route<{ id: string }>({ auth: 'admin' }, async ({ req, params, auth }) => {
    const id = idParam(params.id);
    const d = zodSchema_cameraRemove.parse(await req.json().catch(() => ({})));
    await removeCamera(id, d.purgeRecordings);
    LogSystem.info(261214190803, `Câmera #${id} removida${d.purgeRecordings ? ' (com as gravações)' : ''}`, { userId: auth.user.id });
    return { msg: '261214190804 - Câmera removida' };
});
