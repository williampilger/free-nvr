'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.12.14 - Estado do app (sessão, nome do sistema, primeiro acesso) + guarda das telas
 *  - sistema sem usuário: toda tela vai para /setup
 *  - sem sessão: vai para /entrar (e volta para onde estava depois)
 *  - tela de admin com usuário que só assiste: volta para o início
 */
import { usePathname, useRouter } from 'next/navigation';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { AppState } from '@nvr/shared';
import API from '@/api';

type Ctx = {
    ready: boolean;
    state: AppState | null;
    /** sem conexão com o servidor na primeira carga */
    offline: boolean;
    refresh: () => Promise<AppState | null>;
    logout: () => Promise<void>;
};

const AccountCtx = createContext<Ctx>({ ready: false, state: null, offline: false, refresh: async () => null, logout: async () => { } });

export function AccountProvider({ children }: { children: ReactNode }) {
    const [state, setState] = useState<AppState | null>(null);
    const [offline, setOffline] = useState(false);
    const refresh = useCallback(async () => {
        const r = await API.state();
        if (r.success) { setState(r.data); setOffline(false); return r.data; }
        setOffline(!r.conex || r.reqStat >= 500);
        return null;
    }, []);
    const logout = useCallback(async () => {
        await API.auth.logout();
        await refresh();
    }, [refresh]);
    useEffect(() => { void refresh(); }, [refresh]);
    useEffect(() => {
        if (state?.systemName) document.title = state.systemName;
    }, [state?.systemName]);
    return <AccountCtx.Provider value={{ ready: !!state, state, offline, refresh, logout }}>{children}</AccountCtx.Provider>;
}

export const useAccount = () => useContext(AccountCtx);

export const useIsAdmin = () => useAccount().state?.session?.user.role === 'admin';

/** Protege a tela. `public`: /entrar e /setup. Retorna true quando pode renderizar. */
export function useGuard(kind: 'user' | 'admin' | 'public' | 'setup' = 'user'): boolean {
    const { ready, state } = useAccount();
    const router = useRouter();
    const path = usePathname();
    let target: string | null = null;
    if (ready && state) {
        if (state.needsSetup) target = kind === 'setup' ? null : '/setup';
        else if (kind === 'setup') target = state.session ? '/' : '/entrar';
        else if (kind === 'public') target = state.session ? '/' : null;
        else if (!state.session) target = `/entrar?next=${encodeURIComponent(path)}`;
        else if (kind === 'admin' && state.session.user.role !== 'admin') target = '/';
    }
    useEffect(() => { if (target) router.replace(target); }, [target, router]);
    return ready && !target;
}
