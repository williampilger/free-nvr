/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - PTZ: marcar posição padrão / limites na posição de agora, recalibrar, ligar o seguir movimento
 */
import { zodSchema_ptzSetup } from '@nvr/shared';
import { idParam, route } from '@/lib/authenticate';
import { ptzSetup } from '@/server/ptz';

/** 🔐 admin */
export const POST = route<{ id: string }>({ auth: 'admin' }, async ({ req, params, auth }) => ptzSetup(auth, idParam(params.id), zodSchema_ptzSetup.parse(await req.json())));
