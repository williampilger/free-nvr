'use client';
/**
 * Authenty AE - Bom Princípio-RS  |  github.com/authentyAE
 * by: will.i.am                   |  github.com/williampilger
 *
 * 2026.10.23 - Instalação do app (PWA): guarda o `beforeinstallprompt` (Android/Chrome) para o botão "Instalar"
 *
 * O evento dispara cedo, muitas vezes antes de a tela que oferece a instalação montar: por isso o listener fica no
 * escopo do módulo (importado pelo ServiceWorker, que monta com o app).
 * iOS (Safari e Chrome, ambos WebKit) nunca dispara o evento: lá o caminho é o manual (Compartilhar > Adicionar à
 * Tela de Início), que dá para oferecer já na primeira visita (ver IosInstallGuideModal).
 * 2026.11.26 - Copiado do financeiro
 * 2026.12.11 - Copiado do passwords
 * 2026.12.14 - Copiado do webcast
 */
import { useSyncExternalStore } from 'react';

type BeforeInstallPromptEvent = Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

export type InstallState = {
    /** prompt nativo disponível (Android/Chrome/Edge) */
    canPrompt: boolean;
    /** iPhone/iPad: só a instalação manual */
    ios: boolean;
    /** já aberto como app instalado */
    installed: boolean;
};

function isIos() {
    if (typeof navigator === 'undefined') return false;
    const iphoneOuIpad = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const ipadOsComoMac = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
    return iphoneOuIpad || ipadOsComoMac;
}

const isStandalone = () => typeof window !== 'undefined'
    && (window.matchMedia('(display-mode: standalone)').matches || (window.navigator as Navigator & { standalone?: boolean }).standalone === true);

const SERVER: InstallState = { canPrompt: false, ios: false, installed: false };
let deferred: BeforeInstallPromptEvent | null = null;
let state: InstallState = SERVER;
const listeners = new Set<() => void>();

function set(p: Partial<InstallState>) {
    state = { ...state, ...p };
    listeners.forEach(l => l());
}

if (typeof window !== 'undefined') {
    state = { canPrompt: false, ios: isIos(), installed: isStandalone() };
    window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        deferred = e as BeforeInstallPromptEvent;
        set({ canPrompt: true });
    });
    window.addEventListener('appinstalled', () => {
        deferred = null;
        set({ canPrompt: false, installed: true });
    });
}

/** Abre o prompt nativo. true = o usuário aceitou */
export async function promptInstall(): Promise<boolean> {
    if (!deferred) return false;
    const ev = deferred;
    try {
        await ev.prompt();
        return (await ev.userChoice).outcome === 'accepted';
    } finally {
        // o mesmo evento não pode ser usado de novo
        deferred = null;
        set({ canPrompt: false });
    }
}

const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function useInstallPrompt(): InstallState {
    return useSyncExternalStore(subscribe, () => state, () => SERVER);
}
