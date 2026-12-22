/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Proteger um trecho já gravado (vira gravação manual com aquele horário)
 */
import { zodSchema_recordingsProtect } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { protectRange } from '@/server/recordings';

/** 🔐 quem vê a câmera */
export const POST = route({}, async ({ req, auth }) => protectRange(auth, zodSchema_recordingsProtect.parse(await req.json())));
