/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Ajustes gerais (os travados pelo .env aparecem como tal)
 */
import { getSettings, saveSettings } from '@nvr/db';
import { settingEnvName, zodSchema_settings, type SettingsInfo } from '@nvr/shared';
import { route } from '@/lib/authenticate';

/** 🔐 admin */
export const GET = route({ auth: 'admin' }, async (): Promise<SettingsInfo> => getSettings());

/** 🔐 admin */
export const PUT = route({ auth: 'admin' }, async ({ req }) => {
    const ignored = await saveSettings(zodSchema_settings.parse(await req.json()));
    return {
        msg: ignored.length ? `261214191501 - Salvo. Definidos no .env (não mudam aqui): ${ignored.map(settingEnvName).join(', ')}` : '261214191502 - Configurações salvas',
        ...(await getSettings()),
    };
});
