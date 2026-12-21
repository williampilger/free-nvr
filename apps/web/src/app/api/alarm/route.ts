/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.21 - Modo geral do alarme: pelos horários / armado agora / desarmado
 */
import { zodSchema_alarmMode } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { alarmModeInfo, changeAlarmMode } from '@/server/alerts';

/** 🔐 usuário */
export const GET = route({}, async () => alarmModeInfo());

/** 🔐 admin */
export const POST = route({ auth: 'admin' }, async ({ req, auth }) => changeAlarmMode(auth, zodSchema_alarmMode.parse(await req.json()).mode));
