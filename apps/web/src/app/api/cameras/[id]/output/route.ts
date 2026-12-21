/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Luz e sirene da câmera (ONVIF)
 */
import { zodSchema_cameraOutput } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { cameraOutput } from '@/server/alerts';

/** 🔐 luz: quem vê a câmera; sirene: administrador */
export const POST = route<{ id: string }>({}, async ({ req, params, auth }) => {
    const d = zodSchema_cameraOutput.parse(await req.json());
    return cameraOutput(auth, idParam(params.id), d.which, d.on);
});
