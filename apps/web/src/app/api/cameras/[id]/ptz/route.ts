/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - PTZ de uma câmera: situação (posição, quem está mexendo) e joystick (mover / parar / posição padrão)
 */
import { zodSchema_ptzCommand } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { ptzCommand, ptzState } from '@/server/ptz';

/** 🔐 quem pode ver a câmera */
export const GET = route<{ id: string }>({}, async ({ params, auth }) => ({ state: await ptzState(auth, idParam(params.id)) }));

/** 🔐 quem pode ver a câmera e mover (administrador, ou todos se a câmera permitir). ⚠️ repetido a cada ~300 ms enquanto o joystick está pressionado */
export const POST = route<{ id: string }>({}, async ({ req, params, auth }) => ({
    state: await ptzCommand(auth, idParam(params.id), zodSchema_ptzCommand.parse(await req.json())),
}));
