/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Ajustes gerais (tabela settings) com trava pelo .env (NVR_<CHAVE>) e as chaves internas
 */
import { DEFAULT_SETTINGS, SETTINGS_SCHEMA, settingFromEnv, type SettingKey, type Settings } from '@nvr/shared';
import { prisma } from './client';

const KEYS = Object.keys(DEFAULT_SETTINGS) as SettingKey[];

/** Ajustes efetivos: .env (travado) > banco > padrão */
export async function getSettings(): Promise<{ values: Settings, lockedByEnv: SettingKey[] }> {
    const rows = await prisma.setting.findMany({ where: { key: { in: KEYS } } });
    const db = new Map(rows.map(r => [r.key, r.value]));
    const values = { ...DEFAULT_SETTINGS } as Record<SettingKey, unknown>;
    const lockedByEnv: SettingKey[] = [];
    for (const k of KEYS) {
        const fromEnv = settingFromEnv(k, process.env);
        if (fromEnv !== undefined) {
            values[k] = fromEnv;
            lockedByEnv.push(k);
            continue;
        }
        const raw = db.get(k);
        if (raw === undefined) continue;
        try {
            const r = SETTINGS_SCHEMA.shape[k].safeParse(JSON.parse(raw));
            if (r.success) values[k] = r.data;
        } catch { /* valor corrompido: fica o padrão */ }
    }
    return { values: values as Settings, lockedByEnv };
}

/** Grava os ajustes informados (os travados pelo .env são ignorados). Retorna as chaves ignoradas. */
export async function saveSettings(patch: Partial<Settings>): Promise<SettingKey[]> {
    const ignored: SettingKey[] = [];
    const ops = [];
    for (const [k, v] of Object.entries(patch) as [SettingKey, unknown][]) {
        if (!KEYS.includes(k) || v === undefined) continue;
        if (settingFromEnv(k, process.env) !== undefined) { ignored.push(k); continue; }
        const value = JSON.stringify(v);
        ops.push(prisma.setting.upsert({ where: { key: k }, create: { key: k, value }, update: { value } }));
    }
    if (ops.length) await prisma.$transaction(ops);
    await bumpConfigRev();
    return ignored;
}

// ─── Chaves internas ────────────────────────────────────────────────────────

export async function getInternal<T>(key: `_${string}`): Promise<T | null> {
    const row = await prisma.setting.findUnique({ where: { key } });
    if (!row) return null;
    try { return JSON.parse(row.value) as T; } catch { return null; }
}

export async function setInternal(key: `_${string}`, value: unknown) {
    const v = JSON.stringify(value);
    await prisma.setting.upsert({ where: { key }, create: { key, value: v }, update: { value: v } });
}

/** Avisa o recorder que câmeras/ajustes mudaram (ele confere a cada ~2 s) */
export async function bumpConfigRev() {
    await setInternal('_configRev', Date.now());
}

export const getConfigRev = async () => (await getInternal<number>('_configRev')) ?? 0;
