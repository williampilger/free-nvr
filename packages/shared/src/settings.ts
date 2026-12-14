/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Configurações gerais (tela Configurações). Cada uma pode ser travada pelo .env com `NVR_<CHAVE>`
 *   (ex.: NVR_RETENTION_DAYS=15): a tela mostra o valor e avisa que vem do .env.
 */
import { z } from 'zod';

export const SETTINGS_SCHEMA = z.object({
    /** nome que aparece no topo e no app instalado */
    systemName: z.string().trim().min(1).max(60),
    /** dias que as gravações ficam guardadas (padrão das câmeras sem valor próprio) */
    retentionDays: z.number().int().min(1).max(3650),
    /** uso máximo do disco das gravações (%): acima disso, as gravações mais antigas são apagadas */
    maxDiskPercent: z.number().int().min(10).max(98),
    /** backup automático da configuração (câmeras, usuários e ajustes; NÃO as gravações) */
    backupEnabled: z.boolean(),
    /** hora do backup automático (0-23, fuso do servidor) */
    backupHour: z.number().int().min(0).max(23),
    /** quantos backups automáticos manter */
    backupKeep: z.number().int().min(1).max(365),
});
export type Settings = z.infer<typeof SETTINGS_SCHEMA>;
export type SettingKey = keyof Settings;

export const DEFAULT_SETTINGS: Settings = {
    systemName: 'Free NVR',
    retentionDays: 30,
    maxDiskPercent: 90,
    backupEnabled: true,
    backupHour: 3,
    backupKeep: 14,
};

/** systemName -> NVR_SYSTEM_NAME */
export const settingEnvName = (key: SettingKey) => `NVR_${key.replace(/[A-Z]/g, c => `_${c}`).toUpperCase()}`;

/** Lê o valor travado pelo .env (undefined = não travado ou inválido) */
export function settingFromEnv<K extends SettingKey>(key: K, env: Record<string, string | undefined>): Settings[K] | undefined {
    const raw = env[settingEnvName(key)];
    if (raw === undefined || raw.trim() === '') return undefined;
    const def = DEFAULT_SETTINGS[key];
    let v: unknown = raw.trim();
    if (typeof def === 'number') v = Number(raw);
    if (typeof def === 'boolean') v = ['1', 'true', 'yes', 'sim'].includes(raw.trim().toLowerCase());
    const r = SETTINGS_SCHEMA.shape[key].safeParse(v);
    return r.success ? (r.data as Settings[K]) : undefined;
}
