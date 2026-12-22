/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.22 - Vários eventos de uma vez: pôr/tirar tag, proteger, tirar a proteção, excluir só o evento.
 * (Excluir com o vídeo vai por recordings/delete, com `ranges`.)
 */
import { zodSchema_eventsBulk } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { eventsBulk } from '@/server/events';

/** 🔐 (tirar a proteção e excluir: 🔐 admin, conferido em eventsBulk) */
export const POST = route({}, async ({ req, auth }) => ({ result: await eventsBulk(auth, zodSchema_eventsBulk.parse(await req.json())) }));
