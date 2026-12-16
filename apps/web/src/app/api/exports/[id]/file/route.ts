/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.16 - Baixar o arquivo de uma exportação pronta (MP4 ou ZIP)
 */
import { idParam, route } from '@/lib/authenticate';
import { InputError } from '@/lib/errors';
import { getOwnExport } from '@/server/exports';
import { exportPath, sendFile } from '@/server/files';

/** 🔐 só a própria */
export const GET = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const e = await getOwnExport(auth, idParam(params.id));
    if (e.status !== 'done' || !e.file) throw new InputError('A exportação ainda não está pronta', 261216150201);
    const zip = e.file.endsWith('.zip');
    return sendFile(req, exportPath(e.file), { type: zip ? 'application/zip' : 'video/mp4', downloadName: e.fileName ?? (zip ? 'cameras.zip' : 'gravacao.mp4'), cache: 'private, no-cache' });
});
