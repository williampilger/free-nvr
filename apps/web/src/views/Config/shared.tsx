'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Peças comuns da área Configurar: abas e ajustes (com a trava do .env)
 * 2026.12.22 - Aba Tags
 */
import { useEffect, useState, type ReactNode } from 'react';
import { settingEnvName, type SettingKey, type Settings, type SettingsInfo } from '@nvr/shared';
import API from '@/api';
import { Tabs } from '@/components/ui';

export const ConfigTabs = () => (
    <Tabs items={[
        { href: '/config', label: 'Geral' },
        { href: '/config/cameras', label: 'Câmeras' },
        { href: '/config/usuarios', label: 'Usuários' },
        { href: '/config/tags', label: 'Tags' },
        { href: '/config/backup', label: 'Backup' },
    ]} />
);

/** ajustes em edição + salvar só o que mudou */
export function useSettings() {
    const [info, setInfo] = useState<SettingsInfo | null>(null);
    const [draft, setDraft] = useState<Settings | null>(null);
    useEffect(() => { void API.settings.get().then(r => { if (r.success) { setInfo(r.data); setDraft(r.data.values); } }); }, []);
    const set = <K extends SettingKey>(k: K, v: Settings[K]) => setDraft(d => (d ? { ...d, [k]: v } : d));
    const locked = (k: SettingKey) => !!info?.lockedByEnv.includes(k);
    const save = async (keys: SettingKey[]) => {
        if (!draft) return;
        const patch: Partial<Settings> = {};
        for (const k of keys) if (!locked(k)) (patch as Record<string, unknown>)[k] = draft[k];
        const r = await API.settings.save(patch);
        if (r.success) { setInfo(r.data); setDraft(r.data.values); }
    };
    return { info, draft, set, locked, save };
}

/** aviso "definido no .env" ao lado do campo */
export function EnvLock({ k, locked, children }: { k: SettingKey, locked: boolean, children: ReactNode }) {
    return (
        <div>
            {children}
            {locked && <span className="mt-1 block text-xs text-warn">Definido no .env ({settingEnvName(k)}): para mudar, altere lá e reinicie.</span>}
        </div>
    );
}
