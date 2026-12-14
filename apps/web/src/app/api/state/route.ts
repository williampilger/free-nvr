/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Estado do app: primeiro acesso pendente? nome do sistema, sessão atual
 */
import { getSettings } from '@nvr/db';
import { NVR_VERSION, type AppState } from '@nvr/shared';
import { route } from '@/lib/authenticate';
import { needsSetup } from '@/server/users';

/** 🔓 a primeira chamada de toda tela */
export const GET = route({ auth: 'optional' }, async ({ auth }): Promise<AppState> => ({
    needsSetup: await needsSetup(),
    systemName: (await getSettings()).values.systemName,
    session: auth ? { user: auth.user, deviceName: auth.deviceName } : null,
    version: NVR_VERSION,
}));
